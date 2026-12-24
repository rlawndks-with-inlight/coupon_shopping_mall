import _ from "lodash";
import { askGuestSignup } from './guest-prompt';
import { axiosIns } from "./axios";
import { apiManager } from "./api";
import axios from "axios";
import toast from "react-hot-toast";
import i18n from "src/locales/i18n";

import { returnMoment, isPurchasable, getProductStatus, commarNumberWithUnit } from "./function";
import { getLocalStorage } from "./local-storage";
import { isDemoHost } from "src/components/main-site/frameList";
import { findMissingRequired } from "src/data/order-form-types";
import { requiredGroups, isComboMode, findCombination, optionExtraPrice, maxOrderable, isAddon, closeOptionLine, optionLines, purchaseUnits, removeOptionLine, setOptionLineCount, toggleAddonLine } from "src/data/product-options";
import { makeOrdNum } from 'src/utils/function';
import { stampRetryDraft } from 'src/utils/order-draft';
import { 링크화면으로 } from 'src/utils/pay-link';
import { formatLang } from 'src/utils/format';
import { 추가배송비, 추가비줄, 섬안내 } from './island-fee';

// 손님에게 뜨는 안내는 반드시 이걸 거친다.
//
// 이 파일은 컴포넌트가 아니라 useLocales() 를 쓸 수 없다. 그래서 예전엔 toast 에
// 한국어를 그대로 박아 뒀는데, 담기·구매가 막히는 순간의 안내가 전부 한국어로 떴다.
// 해외 판매가 이 서비스의 소구점인데 정작 '왜 막혔는지'를 못 읽는 셈이었다.
//
// api.js 의 serverMessage 와 같은 방식이다 — i18n 을 직접 부르고, 사전 키는
// 한국어 원문 그대로 쓴다(이 저장소 규칙). i18next 는 못 찾은 키를 원문으로 돌려주므로
// 사전에 없는 문구도 예전과 똑같이 동작한다.
// try/catch 는 안전장치다 — 안내 한 줄 때문에 구매 흐름이 끊기면 안 된다.
const 번역 = (문구, 값) => {
    try { return i18n.t(문구, 값); } catch { return 문구; }
};

// 브랜드 공통 배송비 정책 (설정 > 배송비설정). 정책이 설정된 경우에만 활성.
// - delivery_fee_default: 주문당 기본 배송비
// - free_ship_min: 이 금액 이상이면 무료배송(0=미사용)
// 정책 미설정(둘 다 0) 브랜드는 active:false → 기존 상품별 배송비 동작을 그대로 유지(하위호환).
// 이 상품에 걸린 손님 입력항목. 없으면 빈 배열.
//
// 상품 상세 응답(product.order_form_fields)에 실려 오고, 장바구니 줄에도 그대로 남는다.
// 예전엔 몰 설정(themeDnsData.order_form)에서 읽어 **그 몰의 모든 상품**에 같은 칸이 떴다 —
// 답례품만 사는 손님에게도 행사날짜를 물었다.
export const getOrderFormFields = (product) => {
    // 본사가 켠 몰에서만 쓴다(설정관리 › 데모설정 › 손님 입력항목 사용여부). 기본은 꺼짐.
    // 껐는데 상품에 값이 남아 있어도 손님 화면에는 안 나오고 필수검사도 안 걸린다 —
    // '안 보이는 걸로' 가 반쪽이면 껐는데도 구매가 막히는 몰이 생긴다.
    try {
        const dns = JSON.parse(getLocalStorage('themeDnsData') || '{}');
        if (Number(dns?.setting_obj?.is_use_order_form) !== 1) return [];
    } catch (e) {
        return [];
    }
    const fields = product?.order_form_fields;
    return Array.isArray(fields) ? fields : [];
};

export const 배송정책 = () => {
    try {
        const dns = JSON.parse(getLocalStorage('themeDnsData') || '{}');
        const s = dns?.setting_obj || {};
        const base = parseInt(s.delivery_fee_default || 0) || 0;
        const freeMin = parseInt(s.free_ship_min || 0) || 0;
        return { active: base > 0 || freeMin > 0, base, freeMin };
    } catch (e) {
        return { active: false, base: 0, freeMin: 0 };
    }
}

// 제주·도서산간 추가배송비(2026-11-12) — 판정·금액은 island-fee.js(서버와 같은 파일).
// 배송지가 없으면(아직 주소를 안 고름) 0원. 설정 안 한 몰도 0원이라 예전과 같다.
const 몰설정 = () => {
    try { return JSON.parse(getLocalStorage('themeDnsData') || '{}')?.setting_obj || {}; } catch (e) { return {}; }
};
export const 섬추가비 = (배송지) => (배송지
    ? 추가배송비({ zonecode: 배송지?.zonecode, addr: 배송지?.addr, country_code: 배송지?.country_code, country_name: 배송지?.country_name }, 몰설정())
    : { region: 'normal', fee: 0, blocked: false });
// 상품 상세·장바구니 안내 한 줄 — 설정 안 한 몰은 빈 문자열.
// 예) 「제주 +3,000원, 그 밖의 섬 지역 +5,000원 추가배송비가 있습니다.」 / 배송 안 함이면 「제주에는 배송하지 않습니다.」
//    「그 밖의 섬 지역」에 이미 '지역'이 있으니 문장 틀에 '지역'을 또 넣지 않는다(「…섬 지역 지역은」이 됐었다).
export const 섬안내문 = (lang) => {
    const 항목 = 섬안내(몰설정());
    if (!항목.length) return '';
    const 받음 = 항목.filter((x) => x.mode === 'charge');
    const 안함 = 항목.filter((x) => x.mode === 'block');
    const 이름 = (r) => (r === 'jeju' ? 번역('제주') : 번역('그 밖의 섬 지역'));
    const 글 = [];
    if (받음.length) 글.push(번역('{{list}} 추가배송비가 있습니다.', { list: 받음.map((x) => `${이름(x.region)} +${commarNumberWithUnit(x.amount, lang)}`).join(', ') }));
    if (안함.length) 글.push(번역('{{list}}에는 배송하지 않습니다.', { list: 안함.map((x) => 이름(x.region)).join(', ') }));
    return 글.join(' ');
};

export const getBrandShipping = (merchandiseSubtotal = 0) => {
    const p = 배송정책();
    if (!p.active) return { active: false, fee: 0 };
    const fee = (p.freeMin > 0 && Number(merchandiseSubtotal) >= p.freeMin) ? 0 : p.base;
    return { active: true, fee };
}

// 상품상세·장바구니 줄에 보여줄 배송비.
//
// [고친 문제] 이 자리들은 상품 테이블의 delivery_fee 를 그대로 찍고 있었다. 브랜드 배송비
// 정책(설정관리 › 배송비설정)을 쓰는 몰은 상품별 값이 0 이라 상세에 '배송비 0원'으로 보였고,
// 장바구니 합계에서만 3,000원이 튀어나왔다. 손님은 무료배송인 줄 알고 담았다가 결제 직전에
// 배송비를 만나고, 가맹점은 '설정한 배송비가 화면에 안 나온다'고 본다.
//
// 상세에서는 아직 몇 개를 담을지 모르므로 **이 상품 하나 기준**으로 판정하고,
// 무료 기준이 있으면 그 기준을 함께 알려 준다(그래야 장바구니에서 0원이 되는 이유가 설명된다).
//
// 반환: { active, fee, free, freeMin }
//   active=false 면 정책 미설정 몰이라 예전처럼 상품별 delivery_fee 를 쓴다.
export const 배송비표시 = (item) => {
    const 상품가 = Number(item?.product_sale_price ?? item?.product_price ?? 0) || 0;
    const 정책 = getBrandShipping(상품가);
    if (!정책.active) {
        const 값 = Number(item?.delivery_fee ?? 0) || 0;
        return { active: false, fee: 값, free: 값 <= 0, freeMin: 0 };
    }
    return { active: true, fee: 정책.fee, free: 정책.fee <= 0, freeMin: 배송정책().freeMin };
};

// 「50,000원 이상 무료배송」 안내. 무료 기준이 없거나 이 상품만으로 이미 무료면 빈 문자열.
// 이 한 줄이 있어야 장바구니에서 배송비가 0 이 되는 이유가 설명된다.
export const 무료배송안내 = (item, lang) => {
    const s = 배송비표시(item);
    if (!s.active || s.free || !(s.freeMin > 0)) return '';
    return 번역('{{amount}} 이상 무료배송', { amount: commarNumberWithUnit(s.freeMin, lang) });
};

// 추가상품 줄인가(장바구니·주문서 줄). 상품가·배송비 없이 추가상품 옵션 가격 × 수량뿐이다.
export const isAddonLine = (line) => Number(line?.addon_line) === 1;

// 줄의 배송비(정책 안 쓰는 몰의 상품별 배송비). 추가상품 줄에는 안 붙는다 — 본상품 줄이 이미 냈다.
// 장바구니 동기화가 delivery_fee 를 서버 값으로 되맞추므로 줄에 0 을 심어 두는 것만으론 부족하다.
const 줄배송비 = (line) => (isAddonLine(line) ? 0 : (Number(line?.delivery_fee) || 0));

export const calculatorPrice = (item) => {// 상품별로 가격
    if (!item) {
        return 0;
    }
    let { product_sale_price, product_price, groups = [], order_count } = item;
    // 조합형이면 선택옵션의 개별 가격 대신 조합 추가금을 쓴다.
    // 장바구니 줄은 상품을 통째로 복사하므로 combinations/option_mode 가 줄에 그대로 남아 있다.
    // 백엔드 recalcOrderAmount 와 규칙이 같아야 한다 — 어긋나면 화면과 청구 금액이 달라진다.
    const product_option_price = optionExtraPrice(item, { groups });
    // 추가상품 줄: 상품가 0, 정가 0(할인 없음), 배송비 0. 백엔드도 같은 규칙이다.
    const 추가상품 = isAddonLine(item);
    const 판매가 = 추가상품 ? 0 : (Number(product_sale_price) || 0);
    const 정가 = 추가상품 ? 0 : (Number(product_price) || 0);
    const delivery_fee = 줄배송비(item);

    return {
        subtotal: (정가 + product_option_price) * order_count + delivery_fee,//할인전가격
        total: (판매가 + product_option_price) * order_count + delivery_fee,//결과
        discount: (정가 - 판매가) * order_count//할인가
    }
}
// 주문 금액 계산 — '화면에 보여줄 값'과 '실제로 청구할 값'이 같은 함수를 쓰게 한다.
//
// 예전엔 두 곳이 각자 계산했다. 주문서 요약(CheckoutSummary)은 상품별 배송비가 포함된
// 합계에 브랜드 배송비를 한 번 더 얹어 보여줬고, 실제 청구는 상품별 배송비를 버리고
// 브랜드 배송비만 1회 부과했다. 그래서 배송비 정책을 켠 브랜드에서
// 고객이 본 금액과 결제되는 금액이 어긋났다. 무료배송 판정 기준도 서로 달랐다
// (화면은 '상품가+배송비', 청구는 '상품가만')。
//
// makePayData 와 같은 규칙이다:
//   라인 상품가 = calculatorPrice(item).total - 그 라인의 delivery_fee
//   배송비      = 브랜드 정책이 켜져 있으면 주문당 1회, 아니면 상품별 delivery_fee 합
//   결제금액    = 상품가 합 + 배송비 - 사용포인트
// 배송지(주문서의 payData)를 주면 제주·도서산간 추가배송비를 더한다 — makePayData 와 같은 규칙.
// delivery 는 기본 배송비만(「배송비」 줄), 추가비는 island.fee 로 따로(「제주 추가배송비」 줄). amount 에는 둘 다 들어간다.
export const calcOrderTotals = (products_, use_point = 0, 배송지 = null) => {
    const products = Array.isArray(products_) ? products_ : [];
    const merchByIdx = [];
    let merchTotal = 0;
    for (let i = 0; i < products.length; i++) {
        const calc = calculatorPrice(products[i]);
        const lineDelivery = 줄배송비(products[i]);
        const lineMerch = (calc?.total ?? 0) - lineDelivery;
        merchByIdx[i] = lineMerch;
        merchTotal += lineMerch;
    }
    const ship = getBrandShipping(merchTotal);
    let delivery = 0;
    const lineDeliveries = [];
    for (let i = 0; i < products.length; i++) {
        const d = ship.active ? (i === 0 ? ship.fee : 0) : 줄배송비(products[i]);
        lineDeliveries[i] = d;
        delivery += d;
    }
    const island = 섬추가비(배송지);
    if (island.fee > 0 && products.length) lineDeliveries[추가비줄(products)] += island.fee;
    const point = Math.max(0, parseInt(use_point) || 0);
    return {
        merchTotal,
        delivery,
        shipActive: ship.active,
        usedPoint: point,
        amount: merchTotal + delivery + island.fee - point,
        merchByIdx,
        lineDeliveries,
        island,
    };
};

// 주문 요약의 금액 줄을 나눈다 — 상품금액(본상품 정가×수량) · 옵션·추가상품(옵션가×수량) · 할인(정가−판매가).
//
// [왜 — 2026-09-11 사장님 결정(안 A)]
// 주문 요약정보에 상품명·옵션 목록을 넣었더니 상품 카드와 같은 줄이 한 페이지에 세 번 나왔다
// (상품 카드 · 오른쪽 요약 · 결제수단 아래 패널). 아마존·가맹점이 준 타 쇼핑몰 예시는 목록을 한 곳에만 두고
// 요약은 금액만 적는다. 9/9 요청 「요약에 옵션도 정리」 는 옵션을 금액 한 줄로 따로 보여 주는 것으로 살린다.
//
// 상품금액 + 옵션·추가상품 − 할인 = calcOrderTotals().merchTotal — 같은 계산을 쪼갠 것이라 청구액과 어긋날 수 없다.
// count 는 본상품 개수다(갈비 2개 → 2). 상품금액이 '개수 × 단가' 로 바로 검산되게 한다. 추가상품은 옆 줄에 있다.
// ⚠ 정가가 판매가보다 작거나 비어 있으면(정가를 안 넣은 옛 상품) 할인은 0 으로 본다. 그대로 빼면
//   할인이 음수가 되어 요약의 합이 안 맞는다(상품금액 칸에 옵션값만 남는 식으로).
export const orderAmountBreakdown = (products_) => {
    const products = Array.isArray(products_) ? products_ : [];
    let goods = 0, options = 0, discount = 0, count = 0;
    for (const p of products) {
        const n = Math.max(0, Number(p?.order_count) || 0);
        options += optionExtraPrice(p, { groups: p?.groups ?? [] }) * n;
        if (isAddonLine(p)) continue;        // 추가상품 줄은 상품가가 없다 — 옵션·추가상품 줄에만 들어간다
        const 판매가 = Number(p?.product_sale_price) || 0;
        const 정가 = Math.max(Number(p?.product_price) || 0, 판매가);
        goods += 정가 * n;
        discount += (정가 - 판매가) * n;
        count += n;
    }
    return { goods, options, discount, count };
};

export const makePayData = async (products_, payData_) => {
    let products = products_;
    let amount = 0;
    let payData = { ...payData_ };

    // 1) 각 라인 상품금액(배송비 제외) 계산
    let merchTotal = 0;
    const merchByIdx = [];
    for (var i = 0; i < products.length; i++) {
        // 추가상품 줄은 이름에 표시를 남긴다 — 관리자 주문관리·부분취소·주문내역이 order_name 만으로도 읽히게.
        products[i].order_name = isAddonLine(products[i])
            ? `${products[i]?.product_name} (추가상품)`
            : products[i]?.product_name;
        const calc = await calculatorPrice(products[i]);
        const lineDelivery = 줄배송비(products[i]);
        const lineMerch = (calc?.total ?? 0) - lineDelivery;
        merchByIdx[i] = lineMerch;
        merchTotal += lineMerch;
    }

    // 2) 브랜드 배송비 정책이 설정돼 있으면 주문단위 배송비로 대체(첫 상품에 1회 부과),
    //    미설정이면 기존 상품별 배송비를 그대로 사용(하위호환).
    const ship = getBrandShipping(merchTotal);
    // 3) 제주·도서산간 추가배송비 — 주문당 한 번, 첫 본상품 줄에 얹는다(서버 recalcOrderAmount 와 같은 자리·같은 금액).
    //    「배송 안 함」 지역이면 주문서가 결제 전에 막는다. 여기까지 오면 서버가 거절한다.
    const 섬 = 섬추가비(payData);
    const 섬줄 = 추가비줄(products);

    for (var i = 0; i < products.length; i++) {
        const lineDelivery = (ship.active
            ? (i === 0 ? ship.fee : 0)
            : 줄배송비(products[i]))
            + (i === 섬줄 ? 섬.fee : 0);
        const order_amount = merchByIdx[i] + lineDelivery;
        amount += order_amount;
        products[i] = {
            id: products[i]?.id,
            order_name: products[i]?.order_name,
            delivery_fee: lineDelivery,
            order_amount: order_amount,
            order_count: products[i]?.order_count,
            groups: products[i]?.groups,
            seller_id: products[i]?.seller_id ?? 0,
            // 서버(recalcOrderAmount)가 이 표시로 '상품가 없이 추가상품 가격만' 으로 다시 계산한다
            addon_line: isAddonLine(products[i]) ? 1 : 0,
        }
    }
    payData = {
        ...payData,
        amount: amount - (payData?.use_point ?? 0),
        products: products,
    }

    return payData;
}
export const onPayProductsByHand = async (products_, payData_) => { // 수기결제(페이베리)
    if (isDemoHost()) {
        toast.error(번역('데모 미리보기에서는 결제할 수 없습니다.'));
        return false;
    }
    let products = products_;
    let pay_data = payData_;
    let payData = await makePayData(products, pay_data);
    let ord_num = makeOrdNum()
    let return_url = `${window.location.protocol}//${window.location.host}/shop/auth/pay-result`
    payData.yymm = payData?.yymm?.split('/');
    payData = {
        ...payData,
        ord_num: ord_num,
        return_url: return_url,
        success_url: return_url + '?result_cd=0000',
        fail_url: return_url + '?result_cd=9999',
        pay_key: payData?.payment_modules?.pay_key,
        mid: payData?.payment_modules?.mid,
        tid: payData?.payment_modules?.tid,
        card_num: payData?.card_num.replaceAll(' ', ''),
        yymm: payData?.yymm[1] + payData?.yymm[0],
    }
    if (payData?.products?.length > 1 || !payData?.item_name) {
        payData.item_name = payData?.products?.length > 1 ? `${payData?.products[0]?.order_name} 외 ${payData?.products?.length - 1}건` : (payData?.products[0]?.order_name || '상품');
    }
    try {
        let insert_pay_ready = await apiManager('pays/hand', 'create', payData);
        if (insert_pay_ready?.id > 0) {
            return {
                ...payData,
                trans_id: insert_pay_ready?.id
            };
        } else {
            return false;
        }

    } catch (err) {
        console.log(err);
        return false;
    }
}
export const onPayProductsByAuth = async (products_, payData_, type) => { // 인증결제(페이베리 & 위루트)
    if (isDemoHost()) {
        toast.error(번역('데모 미리보기에서는 결제할 수 없습니다.'));
        return false;
    }
    let products = products_;
    let pay_data = payData_;
    let payData = await makePayData(products, pay_data);
    let ord_num = makeOrdNum()
    let return_url = `${window.location.protocol}//${window.location.host}/shop/auth/pay-result`
    /*let user_agent = navigator.userAgent;
    if (user_agent.indexOf('iPhone') > -1 || userIsMobile.indexOf("Android") > -1) {
        user_agent = 'WM'
    } else {
        user_agent = 'WP'
    }*/

    if (type == 'payvery') {
        payData = {
            ...payData,
            ord_num: ord_num,
            return_url: return_url,
            success_url: return_url + '?result_cd=0000',
            fail_url: return_url + '?result_cd=9999',
            pay_key: payData?.payment_modules?.pay_key,
            mid: payData?.payment_modules?.mid,
            tid: payData?.payment_modules?.tid,
        }
    } else if (type == 'weroute') {
        payData = {
            ...payData,
            ord_num: ord_num,
            return_url: return_url,
            success_url: return_url + '?result_cd=0000',
            fail_url: return_url + '?result_cd=9999',
            pay_key: payData?.payment_modules?.pay_key,
            mid: payData?.payment_modules?.mid,
            tid: payData?.payment_modules?.tid,
            is_send_email: 0
        }
    }
    if (payData?.products?.length > 1 || !payData?.item_name) {
        payData.item_name = payData?.products?.length > 1 ? `${payData?.products[0]?.order_name} 외 ${payData?.products?.length - 1}건` : (payData?.products[0]?.order_name || '상품');
    }
    try {

        let insert_pay_ready = await apiManager(`pays/${type == 'payvery' ? 'auth' : 'auth_weroute'}`, 'create', payData)
        payData.temp = insert_pay_ready?.id
        // 결제창 키는 몰 설정에 더는 실리지 않는다(2026-12-24, F12 로 보였다). 서버가 DB 에서 읽어 이 주문 응답으로만 준다.
        payData.pay_key = insert_pay_ready?.pay_key ?? '';
        payData.mid = insert_pay_ready?.mid ?? '';
        payData.tid = insert_pay_ready?.tid ?? '';
        if (!insert_pay_ready?.id || !payData.pay_key) {
            toast.error(번역('이 결제수단은 지금 쓸 수 없습니다. 다른 결제수단을 골라 주세요.'));
            return false;
        }

        delete payData.products;
        delete payData.payment_modules;

        let query = Object.entries(payData).map(e => e.join('=')).join('&');
        if (type == 'payvery') {
            window.open(`${process.env.NOTI_URL}/v2/pay/auth?${query}`);
        } else if (type == 'weroute') {
            //window.open(`https://api.routeup.kr/v2/pay/auth?${query}`);
            window.open(`https://api.weroutefincorp.com/v2/pay/auth?${query}`);
        }
        //console.log(products_);
        //console.log(payData_)
        //console.log(payData)
        //console.log(query)

    } catch (err) {
        console.log(err);
        return false;
    }
}
export const onPayProductsByVirtualAccount = async (products_, payData_) => { // 무통장입금
    if (isDemoHost()) {
        toast.error(번역('데모 미리보기에서는 결제할 수 없습니다.'));
        return false;
    }
    let products = products_;
    let pay_data = payData_;
    let payData = await makePayData(products, pay_data);
    let ord_num = makeOrdNum()
    payData.yymm = payData?.yymm?.split('/');
    payData = {
        ...payData,
        ord_num: ord_num,
        pay_key: payData?.payment_modules?.pay_key,
        mid: payData?.payment_modules?.mid,
        tid: payData?.payment_modules?.tid,
        card_num: payData?.card_num.replaceAll(' ', ''),
        yymm: payData?.yymm[1] + payData?.yymm[0],
    }
    if (payData?.products?.length > 1 || !payData?.item_name) {
        payData.item_name = payData?.products?.length > 1 ? `${payData?.products[0]?.order_name} 외 ${payData?.products?.length - 1}건` : (payData?.products[0]?.order_name || '상품');
    }
    try {
        const { data: response } = await axios.post(`https://api.cashes.co.kr/api/v1/viss/request`, {
            compUuid: 'HSTUWO',
            custNm: payData.buyer_name,
            custTermDttm: returnMoment().replaceAll('-', '').replaceAll(':', '').replaceAll(' ', ''),
            custBankCode: payData.bank_code,
            custBankAcct: payData.acct_num,
            custBirth: payData.auth_num,
            custPhoneNo: payData.buyer_phone,
            orderId: payData.ord_num,
            orderItemNm: payData.item_name,
            amount: payData.amount,
            realCompId: `BR23117252`,
        })

        let insert_pay_ready = await apiManager('pays/virtual', 'create', {
            ...payData,
            virtual_bank_code: response?.response?.bankCode,
            virtual_acct_num: response?.response?.bankAcctNo,
            virtual_acct_issued_seq: response?.response?.acctIssuedSeq,
            bank_code: payData?.bank_code,
            acct_num: payData?.acct_num,
        });
        if (insert_pay_ready?.id > 0) {
            if (response?.code == '0000') {
                toast.success(번역('성공적으로 발급 되었습니다.'));
                return {
                    ...payData,
                    trans_id: insert_pay_ready?.id,
                    virtual_account_info: {
                        virtual_bank_code: response?.response?.bankCode,
                        virtual_acct_num: response?.response?.bankAcctNo,
                        virtual_acct_issued_seq: response?.response?.acctIssuedSeq,
                    }
                };
            } else {
                toast.error(response?.message);
                return false;
            }
        } else {
            return false;
        }

    } catch (err) {
        console.log(err);
        return false;
    }
}
export const onPayProductsByPayletter = async (products_, payData_) => { // 카드결제(페이레터-테스트)
    if (isDemoHost()) {
        toast.error(번역('데모 미리보기에서는 결제할 수 없습니다.'));
        return false;
    }
    let products = products_;
    let payData = await makePayData(products, payData_);
    let ord_num = makeOrdNum('PL');
    if (payData?.products?.length > 1 || !payData?.item_name) {
        payData.item_name = payData?.products?.length > 1 ? `${payData?.products[0]?.order_name} 외 ${payData?.products?.length - 1}건` : (payData?.products[0]?.order_name || '상품');
    }
    payData = {
        ...payData,
        ord_num,
        front_url: window.location.origin, // 결제완료 후 리다이렉트할 프론트 주소
    };
    delete payData.payment_modules;
    try {
        let res = await apiManager('pays/card_payletter', 'create', payData);
        if (res?.id > 0 && (res?.online_url || res?.mobile_url)) {
            stampRetryDraft(ord_num); // 실패·취소 시 「다시 결제하기」가 이 주문의 입력값을 찾는다
            const isMobile = /iPhone|Android|iPad|iPod|Mobile/i.test(navigator.userAgent);
            const payUrl = (isMobile && res?.mobile_url) ? res.mobile_url : (res.online_url || res.mobile_url);
            window.location.href = payUrl; // 페이레터 결제창으로 이동
            return { ...payData, trans_id: res.id };
        }
        return false;
    } catch (err) {
        console.log(err);
        return false;
    }
}
// 미리 열어둔 팝업(popup)을 결제 URL(target)로 navigate 하고 결과 메시징을 건다.
//   - forspay_ui: 팝업의 FORSPAY_READY 수신 → init_payload postMessage.
//   - 두 방식 공통: FORSPAY_RESULT 수신 → 성공/실패 결과페이지로 이동.
//   - 팝업을 못 열었으면(차단) 전체 리다이렉트로 폴백(최소 결제는 되게).
const startForspayWindow = (popup, res, payData, target, features) => {
    const isForspayUi = res?.checkout_mode === 'forspay_ui';
    if (!popup || popup.closed) {
        // 팝업 차단 폴백: 새 창 재시도 → 실패 시 현재 창 이동.
        popup = window.open(target, 'forspay_pay', features);
        if (!popup) { window.location.href = target; return; }
    } else {
        popup.location.href = target; // 미리 연 빈 팝업을 결제 URL로 이동(sync_blank_then_navigate)
    }
    let popupOrigin = '*';
    try { popupOrigin = new URL(target).origin; } catch (e) { }
    const ord_num = res?.init_payload?.order?.ord_num || payData?.ord_num || '';
    let handled = false;

    const cleanup = () => {
        window.removeEventListener('message', onMessage);
        clearInterval(closedTimer);
    };
    const goResult = (result_cd, message) => {
        if (handled) return;
        handled = true;
        cleanup();
        try { popup.close(); } catch (e) { }
        // 실패 사유는 주소에 싣지 않는다 — 주소로 넘기면 아무 문구나 넣은 링크로 결과 화면을 꾸밀 수 있다.
        if (typeof message === 'string' && message) {
            try { sessionStorage.setItem('forspayFail', JSON.stringify({ ord_num, message: message.slice(0, 300) })); } catch (e) { }
        }
        // 팝업 메시지로 결과를 정하지 않는다 — 결과 화면이 서버 판정(pays/forspay/verify)을 받아 바꿔 단다(VERIFY).
        // 예전엔 메시지 그대로 띄워서 승인된 결제가 「실패」로(→ 다시 결제), 승인 안 된 결제가 「성공」으로 보일 수 있었다(2026-11-06).
        // 모바일은 복귀가 서버(forspayReturn)를 거쳐 같은 판정을 받는다.
        window.location.href = `/shop/auth/pay-result?result_cd=VERIFY&win_cd=${encodeURIComponent(result_cd || '')}&ord_num=${encodeURIComponent(ord_num)}`;
    };
    const onMessage = (e) => {
        // 팝업 출처만 신뢰한다(보안). 확정은 어차피 웹훅이 하므로 UX 실패는 손해가 없다.
        if (popupOrigin !== '*' && e.origin !== popupOrigin) return;
        const d = e.data || {};
        if (isForspayUi && d.type === 'FORSPAY_READY') {
            try { popup.postMessage(res.init_payload, popupOrigin); } catch (err) { }
            return;
        }
        if (d.type === 'FORSPAY_RESULT') {
            if (d.success || d.code === '0000') goResult('0000');
            else goResult(d.code || '9999', d.message); // 예: PV999 = 사용자 취소
        }
    };
    window.addEventListener('message', onMessage);

    // 결과 메시지 없이 팝업이 닫혀도 서버에 물어 본다 — 승인 직후 창을 닫았으면 결제된 것이고, 아니면 「결제가 취소되었습니다」.
    // 예전엔 안내만 띄우고 주문서에 남겨 둬서, 결제된 손님이 모르고 다시 결제할 수 있었다(2026-11-06).
    const closedTimer = setInterval(() => {
        if (handled) return;
        if (popup.closed) goResult('');
    }, 800);
};

// 여러 곳으로 배송(2026-11-20) — 결제 한 번(포스페이), 서버가 배송지마다 주문을 만든다.
// 배송지마다 makePayData 로 줄 금액·배송비를 만든다(무료배송·제주 추가비가 배송지별, 서버 여러곳주문과 같은 규칙).
// 배송지 목록은 JSON 한 칸(destinations_json)으로 보낸다 — 폼 칸으로 풀면 서버의 요청당 칸 한도에 걸린다.
// 곳들: [{ receiver, addr_phone, zonecode, addr, detail_addr, delivery_memo, 수량: { [줄 번호]: 개수 } }]
export const onPayProductsByForspayMulti = async (products_, payData_, 곳들) => {
    if (isDemoHost()) {
        toast.error(번역('데모 미리보기에서는 결제할 수 없습니다.'));
        return false;
    }
    const isMobile = /iPhone|Android|iPad|iPod|Mobile/i.test(navigator.userAgent);
    const pay_method = payData_?.payment_modules?.pay_method || 'card';
    const features = 'width=480,height=760,scrollbars=yes,resizable=yes';
    let popup = null;
    if (!isMobile && pay_method !== 'link') { // 링크결제는 결제창을 열지 않는다
        try { popup = window.open('', 'forspay_pay', features); } catch (e) { popup = null; }
    }
    const 팝업닫기 = () => { try { if (popup && !popup.closed) popup.close(); } catch (e) { } };
    try {
        const products = Array.isArray(products_) ? products_ : [];
        const destinations = [];
        let amount = 0;
        for (const 곳 of 곳들) {
            // 주문서가 배송지마다 보낼 줄(곳.줄 — 그 배송지 수량)을 정해 넘긴다. 없으면 따로 정한 수량(곳.수량), 그것도 없으면 한 곳당 수량.
            const 줄 = Array.isArray(곳?.줄) ? 곳.줄.map((p) => ({ ...p }))
                : products.map((p, i) => ({ ...p, order_count: 곳?.수량 && typeof 곳.수량 === 'object' ? Number(곳.수량[i]) || 0 : Number(p?.order_count) || 0 })).filter((p) => p.order_count > 0);
            const 배송지 = { zonecode: 곳.zonecode, addr: 곳.addr, country_code: 'KR', country_name: '' };
            const d = await makePayData(줄, { ...배송지, use_point: 0 });
            amount += Number(d.amount) || 0;
            destinations.push({
                receiver: 곳.receiver, addr_phone: 곳.addr_phone, zonecode: 곳.zonecode, addr: 곳.addr,
                detail_addr: 곳.detail_addr || '', delivery_memo: 곳.delivery_memo || '', products: d.products,
            });
        }
        const ord_num = makeOrdNum('FS');
        const 첫줄 = destinations[0]?.products?.[0]?.order_name || '상품';
        const 줄수 = destinations.reduce((s, d) => s + d.products.length, 0);
        const body = {
            brand_id: payData_?.brand_id, user_id: payData_?.user_id,
            buyer_name: payData_?.buyer_name, buyer_phone: payData_?.buyer_phone, password: payData_?.password,
            item_name: 줄수 > 1 ? `${첫줄} 외 ${줄수 - 1}건` : 첫줄,
            amount, use_point: 0, ord_num, pay_method,
            ...(payData_?.link_phone ? { link_phone: payData_.link_phone } : {}), // 링크결제 — 링크를 문자로 받을 번호
            front_url: window.location.origin,
            user_agent: isMobile ? 'MW' : 'WP',
            destinations_json: JSON.stringify(destinations),
        };
        const res = await apiManager('pays/auth_forspay', 'create', body);
        if (res?.id > 0) {
            stampRetryDraft(ord_num);
            // 결제 완료 화면이 「배송지 N곳으로 나눠 주문되었습니다」를 보이게 — 주문번호와 곳 수만 남긴다
            try { sessionStorage.setItem('multiShipOrder', JSON.stringify({ ord_num, count: destinations.length })); } catch (e) { /* noop */ }
            if (res.checkout_mode === 'payment_link') {
                링크화면으로(res, { amount, item_name: body.item_name, link_phone: body.link_phone });
                return { ...body, trans_id: res.id, group_count: res.group_count };
            }
            const target = (res.checkout_mode === 'forspay_ui') ? res.popup_url : res.launch_page_url;
            if (target) {
                if (popup) startForspayWindow(popup, res, { ...body, ord_num }, target, features);
                else window.location.href = target;
                return { ...body, trans_id: res.id, group_count: res.group_count };
            }
        }
        팝업닫기();
        return false;
    } catch (err) {
        팝업닫기();
        console.log(err);
        return false;
    }
}

export const onPayProductsByForspay = async (products_, payData_) => { // 인증결제(포스페이)
    if (isDemoHost()) {
        toast.error(번역('데모 미리보기에서는 결제할 수 없습니다.'));
        return false;
    }
    const isMobile = /iPhone|Android|iPad|iPod|Mobile/i.test(navigator.userAgent);
    // PC: 팝업 창(닫기로 취소). 포스페이 권장(ping browser.defaults)의 sync_blank_then_navigate 대로
    // 결제 클릭과 같은 동기 실행에서 빈 팝업을 먼저 연다(팝업 차단 회피) → 세션 생성 후 결제 URL로 navigate.
    // 모바일: 팝업 창 개념이 없어 새 탭이 되고 카카오페이 등 앱 결제가 불안정하다 →
    //         같은 탭 리다이렉트가 표준·안정적이라 팝업을 열지 않는다(뒤로가기로 취소, 모바일 PG 표준).
    // ★ 최종 확정은 서버 웹훅(noti_url)이 진실원 — 팝업/메시지/이동은 UX용이다.
    // 구매자가 고른 결제수단 키(card/bank/kakaopay/…). 선택 옵션에 실려 옴. 기본은 신용카드.
    const pay_method = payData_?.payment_modules?.pay_method || 'card';
    const features = 'width=480,height=760,scrollbars=yes,resizable=yes';
    let popup = null;
    if (!isMobile && pay_method !== 'link') { // 링크결제는 결제창을 열지 않는다
        try { popup = window.open('', 'forspay_pay', features); } catch (e) { popup = null; }
    }
    const 팝업닫기 = () => { try { if (popup && !popup.closed) popup.close(); } catch (e) { } };

    try {
        let products = products_;
        let payData = await makePayData(products, payData_);
        let ord_num = makeOrdNum('FS');
        if (payData?.products?.length > 1 || !payData?.item_name) {
            payData.item_name = payData?.products?.length > 1 ? `${payData?.products[0]?.order_name} 외 ${payData?.products?.length - 1}건` : (payData?.products[0]?.order_name || '상품');
        }
        payData = {
            ...payData,
            ord_num,
            pay_method,
            front_url: window.location.origin, // 결제완료 후 리다이렉트할 프론트 주소
            user_agent: isMobile ? 'MW' : 'WP',
        };
        delete payData.payment_modules;

        let res = await apiManager('pays/auth_forspay', 'create', payData);
        if (res?.id > 0) {
            stampRetryDraft(ord_num); // 실패·취소 시 「다시 결제하기」가 이 주문의 입력값을 찾는다
            if (res.checkout_mode === 'payment_link') { // 링크결제 — 링크를 들고 기다리는 화면으로(utils/pay-link.js)
                링크화면으로(res, { amount: payData.amount, item_name: payData.item_name, link_phone: payData.link_phone });
                return { ...payData, trans_id: res.id };
            }
            // forspay_ui → embed.popup_url / direct_pg_ui → launch_page_url.
            const target = (res.checkout_mode === 'forspay_ui') ? res.popup_url : res.launch_page_url;
            if (target) {
                if (popup) {
                    startForspayWindow(popup, res, payData, target, features); // PC: 팝업 + 메시징
                } else {
                    window.location.href = target; // 모바일: 같은 탭 이동(표준·앱결제 안정)
                }
                return { ...payData, trans_id: res.id };
            }
        }
        팝업닫기();
        return false;
    } catch (err) {
        팝업닫기();
        console.log(err);
        return false;
    }
}



// 바로구매: 단일 상품을 주문서 페이지로 전달(팝업 대신 페이지 이동). sessionStorage로 넘기고 ?buynow=1.
// 판매 가능한 상품인지 확인하고, 아니면 이유를 알려준다.
//
// 쇼핑몰형 프레임(1·2·3)은 상세화면에서 버튼을 disabled 처리하지만
// 블로그형 상세(views/blog/product/id/demo-1~9)에는 상태를 보는 코드가 아예 없었다.
// 그래서 프레임4~11 고객은 품절·판매중단 상품을 장바구니에 담고 주문서까지 진행한 뒤
// 결제 직전 백엔드(pay.controller 의 구매가능 하드블록)에서야 거절당했다.
//
// 버튼마다 고치는 대신 장바구니·바로구매의 공용 진입점에서 막는다 —
// 어느 프레임이든, 어느 화면에서 부르든 같은 규칙이 걸린다.
// 주의: status 가 없으면 막지 않는다(fail-open).
//   getProductStatus 는 모르는 값에 {} 를 돌려주고 isPurchasable 은 그걸 false 로 본다.
//   그래서 status 를 안 실어 보내는 화면이 하나라도 있으면 멀쩡한 상품의
//   장바구니 담기가 통째로 막힌다. 최종 차단은 어차피 백엔드가 하므로
//   여기서는 '상태를 아는 경우에만' 미리 알려주는 역할로 제한한다.
const assertPurchasable = (product) => {
    const status = product?.status;
    if (status === undefined || status === null || status === '') return true;
    if (isPurchasable(status)) return true;
    const label = getProductStatus(status)?.text || '판매하지 않는';
    // 상태 이름(품절·판매중지 등)도 사전을 거친다 — 안 그러면 문장만 번역되고 이름만 한국어로 남는다.
    toast.error(번역('{{status}} 상품입니다.', { status: 번역(label) }));
    return false;
};

// 고른 옵션 묶음이 같은 그룹인지 판정한다.
//
// 상품에는 성격이 다른 두 가지가 붙는다:
//   옵션그룹(product_option_groups) — { id, group_name, options:[{id, option_name, option_price}] }
//   특성(characters)                — { character_name, character_value } — **id 가 없다**
// 예전엔 `_.findIndex(groups, { id: parseInt(group?.id) })` 하나로만 찾았다.
// 특성은 id 가 undefined 라 parseInt 가 NaN 이 되고, 저장된 쪽에는 id 키 자체가 없어
// 매칭이 늘 실패했다 → 같은 특성을 고를 때마다 새 항목이 쌓였다.
// 그 결과 '색상' 하나짜리 상품인데 selectProductGroups.groups 가 2·3개로 불어나
// 주문 옵션이 중복 표기되고, 장바구니 시그니처도 매번 달라져 같은 줄로 합쳐지지 않았다.
const isSameOptionGroup = (saved, group) => {
    const gid = Number(group?.id);
    if (Number.isFinite(gid) && gid > 0) return Number(saved?.id) === gid;
    const name = group?.character_name ?? group?.group_name;
    if (!name) return false;
    return (saved?.character_name ?? saved?.group_name) === name;
};

// 옵션그룹이 있는 상품은 그룹마다 하나 이상 골라야 한다.
//
// 예전엔 이 검사가 없어서 옵션을 하나도 안 고른 채 장바구니에 담거나 바로구매로 넘어갈 수 있었다.
// 그러면 주문서 '옵션' 칸이 비고, 옵션 추가금액도 안 붙고, 가맹점은 무엇을 보내야 할지 모른다.
// (상품상세에 `//옵션 체크 안해도 저장 되는데 이 부분은 수정할 여지가 있어보임` 주석이
//  프레임1 진입부에 남아 있었다 — 그 자리가 여기다)
//
// assertPurchasable 과 같은 방침으로 **모르면 통과**시킨다.
// 상품 카드처럼 groups 를 싣지 않는 경로에서 담기가 통째로 막히면 안 된다.
// 최종 차단은 어차피 서버가 한다.
//
// ⚠ 여기서 요구하는 것은 `product.groups`(옵션그룹)뿐이다. 특성(characters)은 넣지 않는다.
//   프레임1 상세(ProductDetailsSummary)가 특성을 화면에 안 그리기 때문에, 특성까지 필수로 보면
//   고를 방법이 없는 화면에서 담기·바로구매가 영구히 막힌다.
//   반대로 옵션그룹은 **모든 프레임 상세가 그리도록** 맞춰 두었다(프레임2·3 은 이 검사를 넣은 뒤에야
//   옵션그룹 UI 가 없다는 사실이 드러나서 함께 추가했다). 새 프레임을 만들 때도 같은 전제를 지켜야 한다.
// ⚠ 추가상품(group_type=1)은 **필수가 아니다**. 이것이 이번 개편의 핵심이다.
//   예전엔 모든 그룹이 필수였다. 그래서 '한복 +10,000 / 스냅 +300,000' 을 각각
//   선택지 1개짜리 그룹으로 만든 가맹점의 상품은 355,000원을 붙여야만 살 수 있었다.
const assertOptionsSelected = (product, selectProductGroups) => {
    const required = requiredGroups(product);
    // 목록 카드는 옵션을 안 싣고 담기를 부른다(선택 정보도 없다).
    // 그때 required 가 비어 있다고 통과시키면 옵션 없는 주문이 그대로 접수된다 —
    // 그래서 목록 응답에 '골라야 할 옵션이 몇 개인지'(required_option_count)만 실어 두고
    // 여기서 본다. 개수가 있으면 고를 화면으로 보내야 한다.
    if (required.length == 0 && Number(product?.required_option_count) > 0) {
        toast.error(번역('옵션을 선택해 주세요.'));
        return false;
    }
    if (required.length == 0) return true;
    const picked = Array.isArray(selectProductGroups?.groups) ? selectProductGroups.groups : [];
    // 지금 드롭다운에 떠 있는 조합이 완성됐는지.
    const allPicked = required.every((g) => picked.some(
        (p) => isSameOptionGroup(p, g) && (p?.options?.length ?? 0) > 0
    ));
    // 쌓아 둔 줄이 있으면, 지금 것이 덜 골라졌더라도 담을 것은 있다.
    // 다만 덜 골라진 채로 두면 그 조합만 조용히 빠지므로 마저 고르게 한다 —
    // 모르고 잃는 것보다 한 번 막는 편이 낫다.
    if (optionLines(selectProductGroups).length) {
        const 고르다만것 = picked.some((p) => (p?.options?.length ?? 0) > 0);
        if (고르다만것 && !allPicked) {
            toast.error(번역('고르던 옵션을 마저 선택해 주세요.'));
            return false;
        }
        return true;
    }
    if (!allPicked) {
        toast.error(번역('옵션을 선택해 주세요.'));
        return false;
    }
    // 조합형은 '고른 조합이 실제로 파는 조합인지'까지 봐야 한다.
    // 등록 안 된 조합(예: 분홍/XL 은 안 만듦)을 통과시키면 추가금 0원으로 결제된다.
    if (isComboMode(product) && (product?.combinations?.length ?? 0) > 0) {
        if (!findCombination(product, selectProductGroups)) {
            toast.error(번역('선택하신 조합은 판매하지 않습니다.'));
            return false;
        }
    }
    return true;
};

// 한정판(1인당 구매수 제한)이 걸린 상품은 **회원만** 살 수 있다.
//
// 비회원은 같은 사람인지 확인할 방법이 없어서, 제한을 걸어도 지켜지지 않는다.
// 여기서는 '로그인했는가'만 본다 — 몇 개까지 샀는지는 서버만 알 수 있다(checkPurchaseLimit).
// 담기 단계에서 알려주지 않으면, 담아 놓고 결제 직전에야 못 산다는 걸 알게 된다.
const assertMemberOnly = (product) => {
    if (!(Number(product?.purchase_limit) > 0)) return true; // 한정 상품이 아니다
    const 로그인 = typeof window !== 'undefined' && !!localStorage.getItem('accessToken');
    if (!로그인) {
        toast.error(번역('회원만 구매할 수 있는 한정 상품입니다. 로그인 후 이용해 주세요.'));
        return false;
    }
    return true;
};

// 재고 안에 드는지. 화면이 이미 막고 있지만, 장바구니에 담아 둔 사이 재고가 줄 수 있다.
// 최종 차단은 서버(checkStock)가 하고 여기서는 먼저 알려준다.
const assertStock = (product, selectProductGroups) => {
    // 고른 옵션이 여러 줄이면 **줄마다** 본다.
    // 줄마다 옵션 조합이 다르므로 재고 한도도 줄마다 다르다 —
    // 합쳐서 한 번만 보면 '빨강은 남았는데 파랑이 품절' 인 경우를 놓친다.
    for (const 단위 of purchaseUnits(selectProductGroups)) {
        const 한도 = maxOrderable(product, { groups: 단위.groups });
        if (한도 === null) continue; // 무제한
        if (한도 <= 0) { toast.error(번역('품절된 상품입니다.')); return false; }
        if (단위.count > 한도) { toast.error(번역('재고가 {{n}}개 남았습니다.', { n: 한도 })); return false; }
    }
    return true;
};

// 주문 추가 입력항목(행사일·행사장소 등)의 필수 검사.
//
// 옵션 검사와 같은 관문에 둔다 — 담기·바로구매 양쪽이 이미 여기를 지나므로,
// 한 쪽만 검사하는 실수가 생기지 않는다.
// 무엇이 빠졌는지 이름으로 알려줘야 한다. '필수 항목을 입력하세요'만 뜨면
// 항목이 여럿일 때 어디를 채워야 하는지 알 수 없다.
const assertOrderFormFilled = (product) => {
    const fields = getOrderFormFields(product);
    if (!fields.length) return true; // 입력항목이 안 걸린 상품 — 대부분이 여기다
    const missing = findMissingRequired(fields, product?.order_form_values);
    if (missing) {
        toast.error(번역('{{name}} 항목을 입력해 주세요.', { name: missing.label }));
        return false;
    }
    return true;
};

// ⚠ 추가 입력값은 **상품 객체에 실어** 넘긴다(product.order_form_values).
//   인자를 하나 더 두면 담기·바로구매·구매 다이얼로그 등 부르는 자리마다 고쳐야 하고,
//   한 곳만 빠뜨리면 그 경로에서만 값이 조용히 사라진다.
//   상품에 붙여 두면 DialogBuyNow 처럼 product 를 그대로 넘기는 곳도 저절로 따라온다.
export const startBuyNow = async (product, selectProductGroups, router) => {
    try {
        if (!assertPurchasable(product)) return false;
        if (!assertMemberOnly(product)) return false;
        if (!assertOptionsSelected(product, selectProductGroups)) return false;
        if (!assertStock(product, selectProductGroups)) return false;
        if (!assertOrderFormFilled(product)) return false;
        // 살 수 있는 상품인 게 확인된 뒤에 묻는다.
        // 앞에 두면 품절 상품을 눌러도 회원가입 창부터 뜬다.
        if (!(await askGuestSignup())) return false;
        // 고른 옵션이 여러 줄이면 줄마다 하나씩 만든다.
        // 줄이 없으면(옵션 없는 상품·목록 카드에서 부른 경우) 예전과 똑같이 하나다 —
        // purchaseUnits 가 그 경우를 한 줄짜리 배열로 돌려준다.
        const items = purchaseUnits(selectProductGroups).map((u) => ({
            ...product,
            groups: u.groups,
            order_count: u.count,
            // 값은 이 줄에 붙어 주문서를 거쳐 백엔드까지 그대로 간다.
            order_form_values: product?.order_form_values ?? {},
            addon_line: u.addon ? 1 : 0,
            ...(u.addon ? { delivery_fee: 0 } : {}),
        }));
        // 주문서는 buyNowItem 을 배열로도 읽는다(예전 형태인 객체 하나도 그대로 읽는다).
        sessionStorage.setItem('buyNowItem', JSON.stringify(items.length === 1 ? items[0] : items));
        router.push('/shop/auth/order?buynow=1');
    } catch (e) {
        console.log(e);
    }
};

export const getCartDataUtil = async (themeCartData) => {//장바구니 페이지에서 상품 불러오기
    let data = themeCartData ?? [];
    return data;
}
// 장바구니 한 줄을 식별하는 시그니처 — 상품 + 셀러 + 고른 옵션 조합.
// 같은 상품이라도 옵션이 다르면 다른 줄이어야 하고, 옵션까지 같으면 같은 줄이다.
// 옵션 순서가 달라도 같은 조합으로 보도록 정렬한다.
export const cartLineSignature = (line) => {
    const groups = Array.isArray(line?.groups) ? line.groups : [];
    const picked = groups
        // 특성(characters)은 id 가 없다 — 이름으로 대체해야 서로 다른 특성이 구분된다.
        .map((g) => `${g?.id ?? g?.character_name ?? g?.group_name ?? ''}:${(g?.options ?? []).map((o) => o?.id ?? o?.value ?? o?.option_name ?? '').sort().join('|')}`)
        .sort()
        .join(';');
    // ⚠ 추가 입력값도 시그니처에 넣는다.
    //   안 넣으면 '같은 한복을 9월 1일과 9월 8일에 각각' 담았을 때 한 줄로 합쳐지고
    //   날짜 하나가 조용히 사라진다(수량만 2가 된다).
    // 추가상품 줄은 같은 상품·같은 옵션이라도 본상품 줄과 다른 줄이다.
    return `${line?.id ?? 0}/${line?.seller_id ?? 0}/${picked}/${orderFormSignature(line?.order_form_values)}${isAddonLine(line) ? '/addon' : ''}`;
};

// 입력값을 순서에 무관하게 문자열 하나로. 값이 없으면 빈 문자열이라 기존 줄과 그대로 맞는다.
const orderFormSignature = (values) => {
    if (!values || typeof values !== 'object') return '';
    return Object.keys(values)
        .filter((k) => {
            const v = values[k];
            return !(v === undefined || v === null || v === false || String(v).trim() === '');
        })
        .sort()
        .map((k) => `${k}=${Array.isArray(values[k]) ? [...values[k]].sort().join('|') : values[k]}`)
        .join('&');
};

// ⚠ async 다. 호출부는 반드시 await 할 것 —
//   안 하면 Promise 가 참으로 읽혀, 담기지도 않았는데 '담았습니다' 가 뜨고 새로고침까지 한다.
//   (검사 guest-prompt.mjs 가 호출부 전체를 훑어 못 박는다)
export const insertCartDataUtil = async (
    product_,
    selectProductGroups_ = {
        count: 1,
        groups: [],
    },
    themeCartData,
    onChangeCartData
) => { //장바구니 버튼 클릭해서 넣기
    try {
        if (!assertPurchasable(product_)) return false;
        if (!assertMemberOnly(product_)) return false;
        if (!assertOptionsSelected(product_, selectProductGroups_)) return false;
        if (!assertStock(product_, selectProductGroups_)) return false;
        // 값은 상품 객체에 실려 온다(startBuyNow 주석 참고).
        const orderFormValues = product_?.order_form_values;
        if (!assertOrderFormFilled(product_)) return false;
        // 담을 수 있는 게 확인된 뒤에 묻는다(품절·옵션 미선택이면 창이 뜨면 안 된다).
        if (!(await askGuestSignup())) return false;
        let cart_data = [...themeCartData];
        let product = product_;
        let selectProductGroups = selectProductGroups_;

        // 고른 옵션이 여러 줄이면 줄마다 담는다.
        // 줄이 없으면(옵션 없는 상품·목록 카드에서 부른 경우) purchaseUnits 가
        // 한 줄짜리 배열을 돌려주므로 예전과 똑같이 한 번만 담긴다.
        for (const 단위 of purchaseUnits(selectProductGroups)) {
            const order_count = 단위.count;
            const groups = 단위.groups;

            // 같은 상품을 같은 옵션으로 또 담으면 새 줄을 만들지 않고 수량을 합친다.
            //
            // 예전엔 무조건 push 했다. 그래서
            //   · 장바구니에 똑같은 줄이 여러 개 쌓이고
            //   · 목록 key 가 row.id 라 React key 가 중복되며(수량 변경이 엉뚱한 줄에 먹는다)
            //   · 상품별 배송비를 쓰는 브랜드는 배송비가 줄 수마다 중복 계산됐다.
            const addon_line = 단위.addon ? 1 : 0;
            const signature = cartLineSignature({ id: product?.id, seller_id: product?.seller_id, groups, order_form_values: orderFormValues, addon_line });
            const found_idx = cart_data.findIndex((line) => cartLineSignature(line) === signature);
            if (found_idx >= 0) {
                const prev = cart_data[found_idx];
                cart_data[found_idx] = {
                    ...prev,
                    order_count: Math.max(1, (parseInt(prev?.order_count) || 1) + order_count),
                };
            } else {
                cart_data.push({
                    ...product,
                    order_count,
                    groups,
                    order_form_values: orderFormValues ?? {},
                    // 추가상품 줄 — 상품가·배송비 없이 추가상품 가격만(calculatorPrice 가 이 표시를 본다)
                    addon_line,
                    ...(addon_line ? { delivery_fee: 0 } : {}),
                });
            }
        }
        onChangeCartData(cart_data);
        return true;
    } catch (err) {
        console.log(err);
        return false;
    }
}
// 주문내역·관리자 주문서에서 옵션 하나를 사람이 읽는 문자열로 바꾼다.
//
// 이미 저장된 주문에는 아래 버그(selectItemOptionUtil 의 옛 분기)로 생긴 형태가 섞여 있다:
//   { value: { id, option_name, ... } }  객체를 통째로 감싼 것
//        → 그대로 렌더하면 React 가 'Objects are not valid as a React child' 로 죽어
//          주문내역 화면이 통째로 백지가 된다.
//   { 0:'블', 1:'랙' }                    문자열을 스프레드해서 글자로 흩어진 것
//        → 옵션명이 공백으로 보여 '무엇을 산 주문인지' 알 수 없다.
// 지난 주문은 되돌릴 수 없으므로 읽는 쪽에서 흡수하고, 가능한 건 원래 값으로 복원한다.
export const getOptionLabel = (option) => {
    if (option === null || option === undefined) return '';
    if (typeof option !== 'object') return String(option);
    if (option.option_name !== null && option.option_name !== undefined) return String(option.option_name);

    const v = option.value;
    if (v !== null && v !== undefined) {
        if (typeof v === 'object') return String(v.option_name ?? v.value ?? '');
        return String(v);
    }
    // {0:'블',1:'랙'} → '블랙' 으로 이어붙여 복원
    const keys = Object.keys(option);
    if (keys.length > 0 && keys.every(k => /^\d+$/.test(k))) {
        return keys.sort((a, b) => Number(a) - Number(b)).map(k => option[k]).join('');
    }
    return '';
};

// 주문 줄의 옵션을 사람이 읽는 글로 — 그룹마다 한 줄.  예) "중량: 2kg 대과( 5-7) (+7,000원)"
//
// 주문서 표의 옵션 칸과 주문 요약정보(사이드바·결제수단 패널)가 **같은 글**을 써야 한다.
// 두 곳이 각자 만들면 한쪽만 추가금이 빠지거나 그룹 이름이 빠진다(2026-09-09 요약에 옵션을 넣으며 합침).
// 변동가는 음수도 허용되므로 부호를 그대로 적는다. 조합형의 조합 추가금은 옵션 개별가가 아니라
// 여기 안 나온다 — 그건 가격 칸의 '옵션 +N' 이 맡는다(optionExtraPrice).
export const orderLineOptionTexts = (row, lang) => {
    const groups = Array.isArray(row?.groups) ? row.groups : [];
    const 부호금액 = (v) => `${v < 0 ? '-' : '+'}${commarNumberWithUnit(Math.abs(v), lang)}`;
    // 옵션명·그룹명도 번역본으로 보인다 — 상품 화면(ProductOptions)은 formatLang 으로 번역해 보이는데
    // 여기만 원문을 써서, 영어 화면 주문서에 「옵션: 옵션 2. 10미 추가」가 한국어로 남았다(해담수산 2026-11-09).
    // 번역본이 없으면 formatLang 이 원문을 돌려준다. 화면 표시용이다 — 주문에 저장되는 값은 건드리지 않는다.
    const 번역 = (obj, column, 원문) => (obj && typeof obj === 'object' && lang ? formatLang(obj, column, lang) : '') || 원문;
    return groups.map((group) => {
        const text = (group?.options ?? [])
            .map((option) => {
                const label = 번역(option, 'option_name', getOptionLabel(option));
                if (!label) return '';
                const add = parseFloat(option?.option_price) || 0;
                return add === 0 ? label : `${label} (${부호금액(add)})`;
            })
            .filter((v) => v !== '')
            .join(' / ');
        if (!text) return '';
        return group?.group_name ? `${번역(group, 'group_name', group.group_name)}: ${text}` : text;
    }).filter(Boolean);
};

// 선택한 옵션 하나를 저장 형태로 맞춘다.
//
// 옵션 값은 두 형태로 들어온다:
//   객체   { id, option_name, option_price, ... }  — 옵션그룹(product_option_groups)을 쓰는 상품
//   문자열 '블랙'                                   — 문자열 옵션만 쓰는 상품
//
// 예전에는 세 분기가 제각각이었다:
//   - {...option} : 문자열이면 {0:'블',1:'랙'} 으로 부서져 옵션명이 사라졌다(프레임2·3)
//   - {value: option} : 객체를 통째로 감싸 option_price 를 잃었다
//     → 추가금액이 0원으로 계산돼 실제보다 싸게 결제됐고(가맹점 손실),
//       주문내역 렌더가 객체를 그리려다 예외로 죽었다(프레임1)
// 한 곳에서 정규화해 세 분기의 shape 을 일치시킨다.
const normalizeSelectedOption = (option) =>
    (option !== null && typeof option === 'object') ? { ...option } : { value: option };

// 이미 담긴 옵션인지. 객체는 id 로, 문자열은 값으로 비교한다.
// (예전엔 _.findIndex(..., { id: parseInt(option?.id) }) 하나로만 봐서
//  문자열 옵션은 id 가 undefined → NaN 이라 중복 판정이 늘 실패했다)
const isSameSelectedOption = (saved, option) =>
    (option !== null && typeof option === 'object')
        ? saved?.id === option?.id
        : saved?.value === option;

// 추가상품은 더 이상 필수 조합 줄에 붙지 않는다 — 제 줄을 갖는다(data/product-options.js 의 toggleAddonLine 주석).
// 2026-09-08 까지는 '방금 만든 줄에 붙이는' 갈래가 있었다(줄 수량에 묶여 소스만 3개를 살 수 없었다).

export const selectItemOptionUtil = (group, option, selectProductGroups, is_option_multiple) => {//아이템 옵션 선택하기
    // ── 선택 목록(줄) 조작 통로 ──────────────────────────────────────────
    //
    // '선택한 옵션' 목록에서 수량을 바꾸거나 줄을 지우려면 selectProductGroups 를
    // 고쳐야 하는데, 그 상태는 프레임 19곳이 각자 들고 있다. 프레임마다 새 콜백을
    // 배선하면 한 곳만 빠뜨려도 그 화면에서만 수량이 안 바뀐다 —
    // 예전에 추가상품 인자를 그렇게 놓쳐 7개 프레임에서 추가상품을 못 뺐다.
    //
    // 그래서 **이미 모든 프레임이 쓰는 이 길목**으로 함께 보낸다.
    // 화면은 onSelect({ [줄조작표]: {...} }) 로 부르고 여기서 갈라낸다.
    const 줄조작 = group?.[줄조작표];
    if (줄조작) {
        // 지금 드롭다운에 떠 있는 조합(아직 안 쌓인 것)의 수량·삭제.
        if (줄조작.type === 'currentCount') {
            const n = Math.floor(Number(줄조작.count) || 0);
            if (n <= 0) return { ...selectProductGroups, groups: [], count: 1 };
            return { ...selectProductGroups, count: n };
        }
        if (줄조작.type === 'clearCurrent') return { ...selectProductGroups, groups: [], count: 1 };
        if (줄조작.type === 'commit') return closeOptionLine(selectProductGroups, 줄조작.groups);
        if (줄조작.type === 'close') return closeOptionLine(selectProductGroups);
        if (줄조작.type === 'remove') return removeOptionLine(selectProductGroups, 줄조작.key);
        if (줄조작.type === 'count') return setOptionLineCount(selectProductGroups, 줄조작.key, 줄조작.count);
        return selectProductGroups;
    }
    // 추가상품은 '지금 선택' 에 들어가지 않는다 — 제 줄(addons)로 간다. 누르면 생기고 다시 누르면 빠진다.
    // 수량은 그 줄의 −/+ 로 따로 정한다(줄조작 count/remove 가 addons 도 함께 다룬다).
    if (isAddon(group)) return toggleAddonLine(selectProductGroups, group, option);
    // 넘겨받은 객체를 변형하지 않고 새 객체를 만들어 돌려준다.
    //
    // 예전엔 인자를 그대로 고쳐서 되돌려줬다. 호출부 11곳이 전부
    // `setSelectProductGroups(결과)` 를 하는데 참조가 같으니 React 가 변화를 못 알아채고
    // 리렌더가 일어나지 않았다 — 옵션을 골라도 선택 표시가 안 바뀌고,
    // 화면이 선택 상태를 반영하지 못했다.
    const groups = [...(selectProductGroups?.groups ?? [])];
    // 특성(characters)은 id 가 없어서 id 매칭이 늘 실패했다 — isSameOptionGroup 참고.
    const find_group_idx = groups.findIndex((saved) => isSameOptionGroup(saved, group));

    // 여러 개 고를 수 있는지는 **그룹 자체가 알고 있다**(추가상품 = group_type 1).
    //
    // 예전엔 이 판단을 호출부가 넘겨주는 인자에만 맡겼다. ProductAddons 는 true 를 넘기는데
    // 화면 쪽 onSelectOption(group, option) 이 세 번째 인자를 받지 않는 프레임이 7개였다 —
    // 그 프레임에서는 추가상품을 **누를 수만 있고 뺄 수가 없었다**. 잘못 고른 추가금을
    // 지우려면 새로고침하는 수밖에 없었고, 손님은 그걸 알 방법이 없다.
    // 화면 11개가 저마다 인자를 옳게 넘기길 기대하는 대신 여기서 그룹을 보고 정한다.
    // (인자를 넘기면 그것도 존중한다 — 선택옵션은 ProductOptions 가 false 로 부른다)
    const 여러개고를수있다 = is_option_multiple || isAddon(group);

    if (find_group_idx >= 0) {
        const current = groups[find_group_idx];
        let options = [...(current?.options ?? [])];
        if (여러개고를수있다) {
            // 추가상품은 다시 누르면 빠진다.
            // 예전엔 넣기만 하고 빼는 길이 없어서, 잘못 고른 추가금을 지우려면
            // 페이지를 새로고침하는 수밖에 없었다.
            const idx = options.findIndex(saved => isSameSelectedOption(saved, option));
            if (idx >= 0) options.splice(idx, 1);
            else options.push(normalizeSelectedOption(option));
        } else {
            options = [normalizeSelectedOption(option)];
        }
        // 다 뺐으면 그룹 자체를 지운다 — 빈 그룹이 남으면 '고른 것'으로 세어져
        // 필수 검사와 장바구니 시그니처가 어긋난다.
        if (!options.length) groups.splice(find_group_idx, 1);
        else groups[find_group_idx] = { ...current, options };
    } else {
        groups.push({
            ...깨끗한그룹(group),
            options: [normalizeSelectedOption(option)]
        });
    }
    const 다음 = { ...selectProductGroups, groups };

    // 골라야 할 것을 전부 골랐을 때 '한 줄로 확정' 하는 일은 여기서 하지 않는다.
    // 이 함수는 상품을 모르기 때문이다(호출부 19곳이 넘겨주지 않는다).
    // 대신 상품을 아는 ProductAddons 가 완성된 순간 줄조작 'close' 를 보낸다 —
    // 그 컴포넌트는 프레임 11개 전부에 들어가 있어 한 곳만 빠뜨릴 여지가 없다.
    return 다음;
}

// 선택 목록(줄) 조작을 실어 보내는 키 이름. 위 selectItemOptionUtil 주석 참고.
export const 줄조작표 = '__lineOp';

// 화면이 실어 보낸 내부 표식(줄조작 등)은 저장 전에 벗긴다.
// 안 벗기면 장바구니(localStorage)와 주문 payload 에 그대로 실려 서버까지 간다.
const 깨끗한그룹 = (group) => {
    if (!group || typeof group !== 'object') return group;
    const { [줄조작표]: _버림, ...나머지 } = group;
    return 나머지;
};
export const getWishDataUtil = async () => {//아이템찜 불러오기
    let result = await apiManager('user-wishs/items', 'list');
    return result;
}
export const insertWishDataUtil = async (item, themeWishData, onChangeWishData) => {//아이템 찜 클릭하기
    try {
        let wish_data = [...themeWishData];
        let find_index = _.findIndex(wish_data, { product_id: parseInt(item?.id) });
        let is_add = true;
        if (find_index >= 0) {
            let result = await apiManager('user-wishs', 'delete', {
                id: wish_data[find_index]?.id,
            })
            //console.log(result)
            window.location.reload()
            wish_data.splice(find_index, 1);
            is_add = false;
        } else {
            let result = await apiManager('user-wishs', 'create', {
                product_id: item?.id,
            })
        }
        let wish_result = await apiManager('user-wishs', 'list');
        wish_result = wish_result?.content ?? 0;
        onChangeWishData(wish_result);
        return {
            is_add
        };
    } catch (err) {
        console.log(err);
        return false;
    }
}