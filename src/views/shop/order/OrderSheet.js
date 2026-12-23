import {
  Box, Button, Card, CardContent, CardHeader, Checkbox, CircularProgress,
  Dialog, Divider, FormControlLabel, Grid, MenuItem, Paper, Stack, TextField,
  ToggleButton, ToggleButtonGroup, Typography,
} from '@mui/material';
import { useEffect, useMemo, useRef, useState } from 'react';
import _ from 'lodash';
import styled from 'styled-components';
import toast from 'react-hot-toast';
import Cards from 'react-credit-cards';
import Payment from 'payment';
import { Title, postCodeStyle } from 'src/components/elements/styled-components';
import { CheckoutCartProductList, CheckoutSummary, CheckoutTotalsBrief } from 'src/views/@dashboard/e-commerce/checkout';
import CheckoutPointField from 'src/views/@dashboard/e-commerce/checkout/CheckoutPointField';
import Label from 'src/components/label/Label';
import EmptyContent from 'src/components/empty-content/EmptyContent';
import Iconify from 'src/components/iconify/Iconify';
import { useSettingsContext } from 'src/components/settings';
import { calcOrderTotals, getCartDataUtil, makePayData, onPayProductsByAuth, onPayProductsByHand, onPayProductsByPayletter, onPayProductsByForspay, onPayProductsByForspayMulti, getOrderFormFields, orderAmountBreakdown, 배송정책 } from 'src/utils/shop-util';
import { 문자번호인가 } from 'src/utils/pay-link';
import MultiShipEditor, { 처음곳들, 곳별금액, 곳의줄, 합친줄, 따로정함, 수량요약, 여러곳검사, 최대곳 } from 'src/views/shop/order/MultiShipEditor';
import { saveRetryDraft, takeRetryDraft, saveSessionDraft, takeSessionDraft, clearOrderDraft } from 'src/utils/order-draft';

import { findMissingRequired } from 'src/data/order-form-types';
import { syncCartWithServer, makeUnavailableMessage, filterUnavailableByProducts } from 'src/utils/cart-sync';
import { forspayMethodList, formatLang } from 'src/utils/format';
import { sanitizePhoneInput, isValidPhoneNumber, makeOrdNum, commarNumberWithUnit, 이름최대 } from 'src/utils/function';
import { KOREA_CODE, OVERSEAS_CODE, formatOverseasAddress, isDomestic } from 'src/data/countries';
import Policy, { POLICY_TYPE } from 'src/pages/shop/auth/policy';
import { useAuthContext } from 'src/layouts/manager/auth/useAuthContext';
import { formatCreditCardNumber, formatExpirationDate } from 'src/utils/formatCard';
import { useModal } from 'src/components/dialog/ModalProvider';
import { apiManager, apiShop, getLastApiError } from 'src/utils/api';
import DialogAddAddress from 'src/components/dialog/DialogAddAddress';
import PostcodeBox from 'src/components/elements/shop/PostcodeBox';
import { useLocales } from 'src/locales';
import PayProductsByAuthHecto from 'src/utils/hecto-auth';
import PayProductsByPhoneHecto from 'src/utils/hecto-phone';
import PayProductsByAuthFintree from 'src/utils/fintree-auth';
import PayProductsByHandFintree from 'src/utils/fintree-hand';
import PayProductsByAuthWayup from 'src/utils/wayup-auth';
import PasswordField from 'src/components/elements/PasswordField';
import StickyBelowHeader from 'src/components/elements/shop/StickyBelowHeader';
import { 포인트사용상한, 포인트쓰는몰 } from 'src/data/point-policy';

const Wrappers = styled.div`
  max-width: 1080px;
  margin: 0 auto;
  width: 92%;
  min-height: 80vh;
  margin-bottom: 8vh;
`;

// 공용 주문서(주문/결제) — 단일 페이지. demo-9 카트의 결제 로직을 그대로 이식하되
// 스텝퍼가 아니라 모든 섹션(주문상품·주문자·배송지·결제수단·약관·요약)을 한 화면에 표시한다.
// 결제모듈(payment_modules)에 설정된 수단만 노출. 가짜 sms_pay는 이식 대상에서 제외.
// 바로구매 보관함(sessionStorage.buyNowItem) 읽기·쓰기.
//
// ⚠ 예전에는 **객체 하나**만 담았고, 되쓸 때도 list[0] 만 저장했다.
//   옵션을 여러 줄 고르고 바로구매를 누르면 첫 줄만 남고 나머지가 조용히 사라진다
//   (상품상세에서 '선택한 옵션' 을 여러 줄로 쌓을 수 있게 되면서 생긴 자리다).
//   그래서 배열로 담고, 예전에 담긴 객체 하나도 그대로 읽는다(탭에 남아 있을 수 있다).
const 바로구매읽기 = (raw) => {
    try {
        const v = JSON.parse(raw);
        if (Array.isArray(v)) return v.filter(Boolean);
        return v ? [v] : [];
    } catch (e) { return []; }
};
const 바로구매쓰기 = (list) => {
    try {
        const 것 = (Array.isArray(list) ? list : []).filter(Boolean);
        if (!것.length) sessionStorage.removeItem('buyNowItem');
        // 한 줄이면 예전과 같은 모양(객체)으로 둔다 — 다른 화면이 그대로 읽는다.
        else sessionStorage.setItem('buyNowItem', JSON.stringify(것.length === 1 ? 것[0] : 것));
    } catch (e) { /* noop */ }
};

// 비회원 주문 비밀번호 길이. DB transactions.password 컬럼 크기와 함께 관리한다.
// (마이그레이션 2026-08-07_widen_transactions_password.sql 로 컬럼을 넓혔다)
const GUEST_PW_MIN = 6;
const GUEST_PW_MAX = 16;

// 서버(pay.controller)가 금액 불일치로 거절할 때 돌려주는 문구의 앞부분.
// "결제금액이 변경되었습니다. 주문서를 새로고침한 뒤 다시 시도해 주세요."
// 이 경우에만 낡은 장바구니 값을 다시 받아온다 — 네트워크 오류·데모 호스트 차단 등
// 금액과 무관한 실패까지 재동기화를 돌리면, 원인과 상관없는 안내가 하나 더 뜨고
// 고객은 무엇을 고쳐야 하는지 더 헷갈린다.
const AMOUNT_MISMATCH_HINT = '결제금액이 변경';

export default function OrderSheet({ router }) {
  const { setModal } = useModal();
  // 주문서는 다국어를 전혀 거치지 않았다 — 결제 직전 화면인데 라벨이 전부 한국어였다.
  const { translate, currentLang } = useLocales();
  // ⚠ 배송 방식은 country_code 로 판정하면 안 된다.
  //    isDomestic('') 는 true 다(빈 값을 KR 로 보정). 해외를 고르면 country_code 를 비우는데
  //    그게 다시 '국내'로 읽혀 토글이 즉시 되돌아왔다 — 눌리지 않는 것처럼 보였다.
  //    '아직 국가를 안 고름('')' 과 '국내(KR)' 는 다른 상태다.
  const [addrMode, setAddrMode] = useState('KR'); // 'KR' | 'OVERSEAS'
  const isKR = addrMode === 'KR';
  // 「여러 곳으로 배송」을 켜기 전의 국내/해외 — 끄면 한 곳 배송 칸을 이 방식으로 되돌린다(켤 때 KR 로 바꾼다)
  const 켜기전주소방식 = useRef(null);
  const { user } = useAuthContext();
  const { themeCartData, onChangeCartData, themeDnsData } = useSettingsContext();
  // thegrazia(74)만 개인통관고유부호를 주문서에서 받는다(해외직구).
  const 통관부호필요 = Number(themeDnsData?.id) == 74;
  const setting_obj = themeDnsData?.setting_obj || {};
  const { max_use_point = 0, point_rate = 0, use_point_min_price = 0, point_policy_type = 'instant', point_use_min = 0 } = setting_obj;

  const [products, setProducts] = useState([]);
  // 서버 동기화가 알려준 '구매할 수 없는 상품' 목록(원본).
  // 이 값을 그대로 결제 차단에 쓰면 안 된다 — 아래 unavailable 참고.
  const [unavailableRaw, setUnavailableRaw] = useState([]);
  // 실제로 결제를 막는 목록 — '지금 주문서에 남아 있는 라인'만 남긴다.
  //
  // 예전엔 동기화 때 만든 목록을 state 에 그대로 들고 결제를 막았다. 안내를 보고
  // 문제 상품을 지워도 그 목록은 다시 계산되지 않아 차단이 영영 풀리지 않았다
  // (지웠는데 계속 "구매할 수 없는 상품" 이라며 막히는 막다른 길).
  // products 에서 파생시키면 라인을 지우는 순간 자동으로 사라진다.
  const unavailable = useMemo(
    () => filterUnavailableByProducts(unavailableRaw, products),
    [unavailableRaw, products]
  );

  const [buyType, setBuyType] = useState(undefined);
  const [buyPayMethod, setBuyPayMethod] = useState(undefined); // 포스페이 수단별 선택 표시용(같은 type 구분)
  const [payLoading, setPayLoading] = useState(false);

  // 배송지(주소록)
  const [addressContent, setAddressContent] = useState({});
  const [addAddressOpen, setAddAddressOpen] = useState(false);
  const [updateAddressOpen, setUpdatedAddressOpen] = useState(false);
  const [addressID, setAddressID] = useState();
  const [selectedAddrId, setSelectedAddrId] = useState(undefined);
  const [directMode, setDirectMode] = useState(false); // 직접 입력(비회원/신규 배송지)
  const [postOpen, setPostOpen] = useState(false);     // 우편번호 검색 팝업
  // 여러 곳으로 배송(2026-11-20) — 결제 한 번에 배송지 최대 10곳. 켠 몰·국내·포스페이일 때만.
  const [여러곳, set여러곳] = useState(false);
  const [곳들, set곳들] = useState([]);
  const [우편대상, set우편대상] = useState(null);   // 우편번호 검색이 채울 배송지 번호(null 이면 보통 배송지)
  // 여러 곳으로 배송의 수량 — 위 상품 목록의 수량이 「한 곳당 수량」이고 배송지마다 그만큼 간다(11/28, MultiShipEditor 주석).
  // 상품 줄이 바뀌면(줄이 빠지거나 더해짐) 「이 곳만 수량 다르게」로 정한 수량을 풀어 한 곳당 수량으로 되돌린다 —
  //   따로 정한 수량은 줄 번호로 기억해서, 줄이 빠지면 번호가 밀려 다른 상품에 붙는다. 주소는 그대로 둔다.
  // 줄 모양은 상품·추가상품 여부·고른 옵션 id 로만 본다 — 옵션 객체 통째(JSON)로 보면 서버에서 최신 가격을 다시 받아 올 때
  //   (runSync) 옵션 정보만 새로 와도 「바뀌었다」고 정한 수량이 풀렸다.
  const 줄모양 = products.map((p) => `${p?.id}/${p?.addon_line ?? 0}/${(p?.groups ?? []).map((g) => `${g?.id ?? g?.group_name ?? ''}:${(g?.options ?? []).map((o) => o?.id ?? o?.option_name ?? '').join(',')}`).join(';')}`).join('|');
  const 지난상품 = useRef(null);
  useEffect(() => {
    const 지난 = 지난상품.current;
    지난상품.current = { 모양: 줄모양 };
    // 처음 불러올 때(빈 목록 → 상품)는 바뀐 것이 아니다 — 되살린 여러 곳 상태(orderDraft)의 수량을 지키지 않으면 새로고침마다 풀린다
    if (!지난 || !지난.모양 || !여러곳) return;
    if (지난.모양 !== 줄모양 && 곳들.some(따로정함)) {
      set곳들((prev) => prev.map((곳) => ({ ...곳, 수량: null })));
      toast(translate('상품이 바뀌어 수량을 다르게 정한 배송지를 한 곳당 수량으로 되돌렸습니다. 확인해 주세요.'));
    }
  }, [줄모양, 여러곳]);
  // 받는 사람이 주문자와 같은 경우가 대부분이다. 로그인한 손님에게 이름·연락처를 다시
  // 치게 하지 않는다 — 기본으로 켜 두고, 다른 사람에게 보낼 때만 끄면 된다.
  // (비회원은 주문자 정보를 이 화면에서 직접 입력하므로 기본 꺼짐 — 아직 채울 값이 없다)
  const [sameAsBuyer, setSameAsBuyer] = useState(!!user?.id);
  const [addressSearchObj, setAddressSearchObj] = useState({
    page: 1, page_size: 10, search: '', user_id: user?.id,
  });

  // 결제 동의 — 전자상거래법상 필수 2종을 개별 항목으로 받는다.
  // (기존엔 '모두 동의' 체크박스 1개에 약관 본문이 연결되지 않은 자리표시자였다)
  // agree1: 이용약관 / agree2: 개인정보 수집·이용. 둘 다 있어야 결제가 진행된다.
  const [agree1, setAgree1] = useState(false);
  const [agree2, setAgree2] = useState(false);
  const [openPolicy, setOpenPolicy] = useState(0); // 0=닫힘, 1=이용약관, 2=개인정보
  const agreeAll = agree1 && agree2;
  const toggleAgreeAll = (checked) => { setAgree1(checked); setAgree2(checked); };

  const [payData, setPayData] = useState({
    brand_id: themeDnsData?.id,
    user_id: user?.id ?? undefined,
    buyer_name: user?.name ?? user?.nickname ?? '',
    ord_num: '',
    installment: 0,
    buyer_phone: user?.phone_num ?? '',
    card_num: '',
    yymm: '',
    auth_num: '',
    card_pw: '',
    addr: '',
    detail_addr: '',
    delivery_memo: '',
    password: '',
    use_point: 0,
  });
  // 주문서에 따로 적은 값이 우선, 없으면 회원정보의 번호.
  const 통관부호값 = String(payData?.unipass ?? user?.unipass ?? '');
  // 비회원 주문 비밀번호 확인 칸. **payData 밖에 둔다** —
  // payData 는 서버로 나가고 초안(order-draft)으로도 저장되는 그릇이라,
  // 확인용 값까지 거기 담으면 안 나가야 할 곳으로 따라간다. 화면에서만 쓴다.
  const [passwordCheck, setPasswordCheck] = useState('');
  const [링크번호직접, set링크번호직접] = useState(null); // 링크결제 문자를 받을 번호 — null 이면 구매자 휴대폰을 따라간다

  useEffect(() => {
    getCart();
  }, []);

  // ⚠ 이 화면에서는 회원가입을 권하지 않는다. 넣었다가 걷어냈다(2026-08-25).
  //
  //   주문서까지 온 손님은 이미 사기로 마음먹은 사람이다. 이름·연락처·배송지를 다 쓰고
  //   비회원 주문 비밀번호까지 정한 뒤에 "회원가입 하시겠어요?" 가 뜨면 방해로만 읽힌다.
  //   유도가 아니라 이탈을 만든다.
  //
  //   유도는 그 앞 단계(장바구니 담기·바로구매)에서 이미 한다. 그 둘을 거치지 않고
  //   주문서에 닿는 길은 없으므로, 모든 손님은 결국 한 번은 권유를 본다.
  //   (shop-util.js 의 insertCartDataUtil · startBuyNow — utils/guest-prompt.js 주석 참고)

  // ── 입력값 보관: 새로고침·결제 취소·「다시 결제하기」일 때만 ────────────────────
  //
  // 주문서는 열 때마다 빈칸(회원은 회원정보)으로 시작한다(2026-11-09 사장님 결정).
  // 결제창까지 갔다가 실패·취소된 주문은 결과 화면(?retry=주문번호)을 거쳐 돌아왔을 때
  // 그 주문에 썼던 값을 채운다. 자세한 흐름은 utils/order-draft.js.
  //
  // ⚠ 카드정보와 **비회원 주문 비밀번호는 저장하지 않는다**. 약관 동의도 다시 누른다.
  // ⚠ 다른 길로 열린 주문서는 남은 값을 지운다 — 남겨 두면 다음 주문에 지난 손님 정보가 뜬다
  //   (9/11·11/9 지적: 주문을 마치고 새로 주문하는데 이전 정보가 나왔다).
  //
  // 가맹점 기준(같은 날): 새로고침하면 남는다. 결제창을 닫거나 취소하면 결과 화면이 이 주문서로 바로 돌려보낸다
  // (?retry=, 그때도 채운다). 휴대폰에서 결제창을 뒤로 가기로 빠져나와도 취소와 같으니 남긴다.
  //
  // ⚠ '새로고침' 은 브라우저 탐색 기록(navigation 항목)으로 판단한다. 그 항목은 **문서를 처음 연 주소**의 것이라,
  //   다른 화면을 새로고침한 뒤 메뉴로 주문서에 와도 type 이 reload 다 — 주소가 지금 주소와 같을 때만 믿는다.
  // ⚠ 복원 표시는 state 여야 한다. ref 로 두면 같은 커밋의 저장 useEffect 가 빈 초기값으로 덮어쓴다
  //   (StrictMode 두 번째 마운트가 그 빈 값을 읽는다 — 실제로 겪었다).
  const [보관준비, set보관준비] = useState(false);
  useEffect(() => {
    const 지금주소 = window.location.pathname + window.location.search;
    let 온길 = '';
    try {
      const 항목 = performance.getEntriesByType('navigation')[0];
      if (항목 && 항목.name === window.location.href) 온길 = 항목.type;
    } catch (e) { /* 모르면 새로 연 것으로 친다 */ }
    const 다시결제 = new URLSearchParams(window.location.search).get('retry');
    let 초안 = (온길 === 'reload' || 온길 === 'back_forward') ? takeSessionDraft(지금주소) : null;
    if (!초안 && 다시결제) 초안 = takeRetryDraft(다시결제);
    if (!초안) {
      clearOrderDraft();
    } else {
      setPayData((prev) => ({ ...prev, ...초안.payData, brand_id: prev.brand_id }));
      const s = 초안.화면상태 ?? {};
      if (typeof s.addrMode === 'string') setAddrMode(s.addrMode);
      if (typeof s.directMode === 'boolean') setDirectMode(s.directMode);
      if (typeof s.sameAsBuyer === 'boolean') setSameAsBuyer(s.sameAsBuyer);
      if (s.selectedAddrId !== undefined && s.selectedAddrId !== null) setSelectedAddrId(s.selectedAddrId);
      // 여러 곳으로 배송 — 배송지 10곳을 다시 쓰게 하지 않는다(결제 실패·취소 뒤 「다시 결제하기」, 새로고침).
      //   11/28 전 초안: 보내는방식 same(곳마다 담은 그대로)은 모두 한 곳당 수량을 따르게, split(나눠 둔 수량)은
      //   배송지마다 따로 정한 수량으로 되살린다 — 담은 수량이 그 합이라 위 목록 숫자는 한 곳당 몫이 아니지만 금액은 맞다.
      if (s.여러곳 === true && Array.isArray(s.곳들) && s.곳들.length >= 2) {
        set여러곳(true);
        const 따로둔 = s.수량방식 === 'base' || s.보내는방식 === 'split';
        set곳들(s.곳들.map((곳) => ({ ...곳, 수량: 따로둔 && 곳?.수량 && typeof 곳.수량 === 'object' ? 곳.수량 : null })));
      }
    }
    set보관준비(true);
  }, []);

  // 새로고침용으로 쓰는 동안 계속 담는다(꺼내는 건 위 조건일 때만).
  useEffect(() => {
    if (!보관준비) return;
    saveSessionDraft(payData, { addrMode, directMode, sameAsBuyer, selectedAddrId, 여러곳, 곳들, 수량방식: 'base' }, window.location.pathname + window.location.search);
  }, [보관준비, payData, addrMode, directMode, sameAsBuyer, selectedAddrId, 여러곳, 곳들]);

  // ── 다른 화면으로 나갈 때 확인 ──────────────────────────────────────────
  // 가맹점 기준: 뒤로 가기·다른 화면 이동이면 "기존 정보가 사라집니다 …" 를 묻는다. 새로고침은 묻지 않는다(남으니까).
  // ⚠ 탭 닫기·주소창 입력은 묻지 않는다 — 브라우저가 문구를 못 바꾸게 하고, 그 기본 창(beforeunload)은
  //   새로고침에도 똑같이 떠서 '새로고침은 그대로' 와 부딪힌다.
  // 아무것도 안 쓴 주문서, 결제창·결과 화면으로 가는 길, 이미 접수된 주문(무통장 등)은 묻지 않는다.
  // '입력' 은 손님이 직접 쓴 값만 센다. 회원정보로 채운 주문자, '주문자와 동일' 로 따라온 받는 사람,
  // 주소록에서 고른 배송지는 나가도 다시 불러오므로 사라지는 정보가 아니다(2026-11-09 사장님 확인).
  const 입력있음Ref = useRef(false);
  {
    const 같게 = (v) => String(v ?? '').trim();
    const 번호 = (v) => String(v ?? '').replace(/\D/g, '');
    const 직접씀 = (칸, 기준, 다듬기 = 같게) => { const v = 다듬기(payData?.[칸]); return !!v && v !== 다듬기(기준); };
    // addressList 는 아래에서 만든다 — 여기서는 원본을 직접 본다.
    const 고른주소 = user?.id ? (addressContent?.content ?? []).find((a) => a?.id == selectedAddrId) : null;
    입력있음Ref.current = !!(
      payData?.password || passwordCheck || 같게(payData?.delivery_memo)
      || 직접씀('buyer_name', user?.id ? (user?.name || user?.nickname) : '')
      || 직접씀('buyer_phone', user?.id ? user?.phone_num : '', 번호)
      || (!sameAsBuyer && (직접씀('receiver', 고른주소?.receiver) || 직접씀('addr_phone', 고른주소?.phone, 번호)))
      || ['addr', 'detail_addr', 'zonecode', 'city', 'state_region', 'country_name'].some((k) => 직접씀(k, 고른주소?.[k]))
      // 여러 곳으로 배송에 쓴 배송지도 나가면 사라지는 입력이다
      || (여러곳 && 곳들.some((곳) => ['receiver', 'addr_phone', 'addr', 'detail_addr', 'delivery_memo'].some((k) => 같게(곳?.[k]))))
    );
  }
  const 나가기문구Ref = useRef('');
  나가기문구Ref.current = translate('기존 정보가 사라집니다. 정말 다른 화면으로 넘어가시겠습니까?');
  useEffect(() => {
    if (!router?.events) return undefined;
    const 내기록 = window.history.state;
    const 그냥가도됨 = (url) => {
      const 경로 = String(url || '').split('?')[0].replace(/\/$/, '');
      return 경로.endsWith('/shop/auth/order') || /\/shop\/auth\/(pay-result|order-complete)$/.test(경로);
    };
    const 나가도되나 = () => !입력있음Ref.current || Object.keys(createdOrderRef.current).length > 0 || window.confirm(나가기문구Ref.current);
    let 이미물음 = false;
    // 뒤로 가기: 브라우저는 이미 한 칸 물러난 뒤다. 머무르면 이 화면 기록을 다시 쌓아 주소를 되돌린다.
    router.beforePopState(({ as }) => {
      if (그냥가도됨(as)) return true;
      if (나가도되나()) { 이미물음 = true; clearOrderDraft(); return true; }
      if (내기록) window.history.pushState(내기록, '', 내기록.as ?? window.location.href);
      return false;
    });
    // 메뉴·링크·버튼으로 이동
    const 이동시작 = (url) => {
      if (이미물음) { 이미물음 = false; return; }
      if (그냥가도됨(url)) return;
      if (!나가도되나()) {
        router.events.emit('routeChangeError');
        // Next 페이지 라우터에는 이동을 멈추는 다른 방법이 없다 — 던져서 멈춘다.
        throw '주문서에 머무름';
      }
      clearOrderDraft();
    };
    // 위에서 던진 것은 오류가 아니다 — 콘솔·오류 화면에 띄우지 않는다.
    const 멈춤무시 = (e) => { if (e?.reason === '주문서에 머무름') e.preventDefault(); };
    router.events.on('routeChangeStart', 이동시작);
    window.addEventListener('unhandledrejection', 멈춤무시);
    return () => {
      router.events.off('routeChangeStart', 이동시작);
      window.removeEventListener('unhandledrejection', 멈춤무시);
      router.beforePopState(() => true);
    };
  }, []);

  // 동의를 해제하면 이미 펼쳐진 결제수단 영역을 닫는다.
  // 핀트리·헥토·웨이업 결제 컴포넌트는 자기 결제 버튼을 갖고 있어 guardBeforePay를 타지 않는다.
  // 그래서 '동의 → 결제수단 선택 → 동의 해제 → 자식 버튼 클릭'으로 동의 없이 결제가 가능했다.
  // buyType을 비우면 그 자식 컴포넌트 자체가 렌더되지 않으므로 우회 경로가 사라진다.
  useEffect(() => {
    if (!agreeAll && buyType) {
      setBuyType(undefined);
      setBuyPayMethod(undefined);
    }
  }, [agreeAll]);

  // 로그인 정보는 JwtContext가 비동기로 채운다(초기 user=null).
  // payData의 useState 초기값은 첫 렌더 1회만 계산되므로 그 시점엔 user가 없어
  // user_id·buyer_name·buyer_phone이 전부 비어 있는 채로 결제까지 갔다.
  // (회원 주문인데 user_id 없이 저장 → 주문내역에서 안 보이고, 휴대폰도 빈 값)
  // user가 도착하면 아직 사용자가 직접 고치지 않은 값만 채워 넣는다.
  useEffect(() => {
    if (!user?.id) return;
    setPayData((prev) => ({
      ...prev,
      user_id: prev.user_id ?? user?.id,
      buyer_name: prev.buyer_name || user?.name || user?.nickname || '',
      buyer_phone: prev.buyer_phone || sanitizePhoneInput(user?.phone_num ?? ''),
    }));
    // 배송지 목록도 여기서 부른다 — 예전엔 getCart 가 로그인 여부와 무관하게 불렀다.
    // 그래서 비회원 주문서에서도 매번 '권한이 없습니다'(403) 가 났고(조용히 버려져 화면엔 안 떴다),
    // 정작 회원은 user 가 도착하기 전에 부른 탓에 첫 조회가 빈손으로 끝나기도 했다.
    onChangeAddressPage(addressSearchObj);
  }, [user?.id]);

  const isBuyNow = () => (typeof window !== 'undefined' && window.location.search.includes('buynow'));

  // 본상품이 없는 추가상품 줄을 걷어낸다(네이버·카페24 규칙 — 추가상품은 본상품과 함께만).
  // 장바구니에서 본상품만 지우고 오면 소스 3개 1,500원짜리 주문이 되는데, 서버도 이 주문을 거부한다.
  // 여기서 먼저 걷어내고 알려야 손님이 결제 단계에서 영문 모를 거절을 받지 않는다.
  const 고아추가상품걷기 = (list) => {
    const 본상품 = new Set((list ?? []).filter((p) => Number(p?.addon_line) !== 1).map((p) => `${p?.id}/${p?.seller_id ?? 0}`));
    const kept = (list ?? []).filter((p) => Number(p?.addon_line) !== 1 || 본상품.has(`${p?.id}/${p?.seller_id ?? 0}`));
    if (kept.length !== (list ?? []).length) toast(translate('본상품이 빠져 추가상품도 함께 뺐습니다.'));
    return kept;
  };

  // 서버의 현재 상품정보로 주문 라인을 갱신한다.
  //
  // 장바구니는 '담을 때의 가격'을 localStorage 에 그대로 들고 있다. 그 사이 관리자가
  // 판매가·배송비·옵션 추가금액을 바꾸면, 결제 직전 서버 재계산(recalcOrderAmount)과
  // 값이 어긋나 "결제금액이 변경되었습니다. 주문서를 새로고침한 뒤 다시 시도해 주세요."로 거절된다.
  // 그런데 새로고침해도 같은 localStorage 를 다시 읽으니 낡은 값이 그대로 복원돼
  // 안내대로 해도 영원히 풀리지 않았다. 여기서 실제로 최신값을 받아 저장소까지 갱신한다.
  // (금액 계산식은 건드리지 않는다 — 계산에 들어가는 입력값만 최신으로 바꾼다)
  const runSync = async (items, changed_message) => {
    // 빈 주문서에서 저장소를 덮어쓰지 않는다(바로구매 항목을 날려버릴 수 있다).
    if (!Array.isArray(items) || items.length == 0) return items;
    const sync = await syncCartWithServer(items);
    if (sync.failed) return items; // 아무것도 확인하지 못했다 — 기존 값을 그대로 둔다
    setProducts(sync.items);
    // 조회에 실패한 라인은 sync.unavailable 에 들어오지 않는다(실패는 차단 사유가 아니다).
    setUnavailableRaw(sync.unavailable);
    if (isBuyNow()) {
      바로구매쓰기(sync.items);
    } else {
      onChangeCartData(sync.items);
    }
    if (sync.unavailable.length > 0) {
      toast.error(makeUnavailableMessage(sync.unavailable));
    } else if (sync.priceChanged && changed_message) {
      toast(changed_message);
    }
    return sync.items;
  };

  // 결제가 거절된 뒤의 후처리.
  // 서버가 '금액 불일치'로 거절했을 때만 최신 금액을 다시 받아온다.
  // since 는 결제 시도 직전 시각 — 그 이후에 기록된 실패만 이번 결제의 사유로 인정한다.
  const resyncIfAmountMismatch = async (since, changed_message) => {
    const err = getLastApiError();
    if (!(err?.at >= since)) return;
    if (!String(err?.message || '').includes(AMOUNT_MISMATCH_HINT)) return;
    await runSync(products, changed_message);
  };

  const getCart = async () => {
    let items = [];
    if (isBuyNow()) {
      // 바로구매: sessionStorage의 단일 상품 사용(장바구니 무관)
      try {
        const raw = sessionStorage.getItem('buyNowItem');
        if (raw) items = 바로구매읽기(raw);
      } catch (e) { /* noop */ }
    } else {
      items = await getCartDataUtil(themeCartData);
    }
    items = 고아추가상품걷기(items);
    setProducts(items);
    await runSync(items, translate("상품 가격이 변경되어 최신 금액으로 갱신했습니다."));
    // ⚠ 배송지 목록은 여기서 부르지 않는다 — 로그인한 사람에게만 있는 자료라
    //   위 [user?.id] 효과가 맡는다(비회원 403 · 회원 첫 조회 실패 둘 다 이 자리 때문이었다).
  };

  // ── 주문상품 수량/삭제 ──
  // 구매불가 안내를 보고 상품을 지우는 통로다. 여기서 저장소까지 같이 정리하지 않으면
  // 새로고침할 때 지운 상품이 되살아나 다시 결제가 막힌다.
  // 바로구매(?buynow)는 장바구니와 무관한 sessionStorage 를 쓴다 —
  // 예전엔 여기서도 onChangeCartData 를 불러, 바로구매 상품을 지우면
  // 엉뚱하게 고객의 진짜 장바구니가 비워졌다.
  const onDelete = (idx) => {
    let list = [...products];
    list.splice(idx, 1);
    list = 고아추가상품걷기(list);
    if (isBuyNow()) {
      바로구매쓰기(list);
    } else {
      onChangeCartData(list);
    }
    setProducts(list);
  };
  // 수량 변경도 저장소에 반영한다(onDelete 와 같은 분기).
  // 예전엔 setProducts 만 해서, 새로고침하거나 동기화가 한 번 돌면 바꾼 수량이
  // 원래대로 되돌아갔다. 요소는 in-place 대신 새 객체로 교체한다.
  const setQuantity = (idx, next) => {
    const count = Math.max(1, parseInt(next) || 1);
    const list = products.map((item, i) => (i == idx ? { ...item, order_count: count } : item));
    if (isBuyNow()) {
      바로구매쓰기(list);
    } else {
      onChangeCartData(list);
    }
    setProducts(list);
  };
  const onDecreaseQuantity = (idx) => setQuantity(idx, (products[idx]?.order_count ?? 1) - 1);
  const onIncreaseQuantity = (idx) => setQuantity(idx, (products[idx]?.order_count ?? 1) + 1);
  const onChangeQuantity = (idx, val) => setQuantity(idx, val);

  // '주문자와 동일' 이 켜져 있는 동안에는 주문자 값을 그대로 따라간다.
  // 비회원이 이름을 나중에 치는 경우가 있어 한 번만 복사하면 빈 값이 남는다.
  useEffect(() => {
    if (!sameAsBuyer) return;
    const 이름 = user?.id ? (user?.name ?? user?.nickname ?? '') : (payData.buyer_name ?? '');
    const 전화 = user?.id ? (user?.phone_num ?? payData.buyer_phone ?? '') : (payData.buyer_phone ?? '');
    setPayData((prev) => (
      prev.receiver === 이름 && prev.addr_phone === 전화
        ? prev                                   // 값이 같으면 그대로 둔다(무한 갱신 방지)
        : { ...prev, receiver: 이름, addr_phone: 전화 }
    ));
  }, [sameAsBuyer, user?.id, user?.name, user?.nickname, user?.phone_num, payData.buyer_name, payData.buyer_phone]);

  // ── 배송지(주소록) ──
  const onChangeAddressPage = async (search_obj) => {
    setAddressContent({ ...addressContent, content: undefined });
    const data = await apiManager('user-addresses', 'list', search_obj);
    setAddressSearchObj(search_obj);
    if (data) setAddressContent(data);
  };
  const onSelectAddress = (item) => {
    setSelectedAddrId(item?.id);
    setPayData({
      ...payData,
      addr: item?.addr,
      detail_addr: item?.detail_addr,
      // 확장 필드(있으면 반영)
      receiver: item?.receiver ?? undefined,
      addr_phone: item?.phone ?? undefined,
      zonecode: item?.zonecode ?? undefined,
      // 국가 정보도 주문에 함께 남긴다 — 주소록 행은 나중에 바뀌거나 지워질 수 있다.
      country_code: item?.country_code || 'KR',
      country_name: item?.country_name ?? undefined,
      // 주소록에서 고른 배송지가 해외면 화면도 해외 모드로 맞춘다.
      city: item?.city ?? undefined,
      state_region: item?.state_region ?? undefined,
    });
    setAddrMode(isDomestic(item?.country_code) ? 'KR' : 'OVERSEAS');
  };
  const onAddAddress = async (address_obj) => {
    const result = await apiManager('user-addresses', (address_obj?.id > 0 ? 'update' : 'create'), { ...address_obj, user_id: user?.id });
    if (result) {
      setAddAddressOpen(false);
      onChangeAddressPage(addressSearchObj);
    }
  };
  const onDeleteAddress = async (id) => {
    const result = await apiManager('user-addresses', 'delete', { id });
    if (result) onChangeAddressPage(addressSearchObj);
  };
  const onUpdateAddress = (id) => {
    setAddressID(id);
    setUpdatedAddressOpen(true);
  };
  // 우편번호 검색 완료 → 주소/우편번호 반영(직접 입력 모드)
  //   상세주소는 비운다 — 앞 주소의 동·호수가 새 주소에 붙어 잘못 배송될 수 있다(주소록 창 DialogAddAddress 와 같은 규칙).
  //   그리고 상세주소 칸으로 커서를 옮긴다 — 주소만 고르고 상세주소를 빠뜨리기 쉽다(11/23 포스몰 지적 뒤 점검).
  //   창이 닫히며 포커스를 「우편번호 검색」 단추로 되돌리지 않게 창에 disableRestoreFocus 를 둔다.
  const 상세주소로 = (id) => setTimeout(() => {
    const el = document.getElementById(id);
    if (el) { el.focus(); el.scrollIntoView?.({ block: 'center' }); }
  }, 150);
  const onCompletePost = (data) => {
    const 주소 = data?.roadAddress || data?.address || '';
    if (우편대상 !== null) {
      // 여러 곳으로 배송의 배송지 하나
      const k = 우편대상;
      set곳들((prev) => prev.map((곳, i) => (i === k ? { ...곳, zonecode: data?.zonecode, addr: 주소, detail_addr: '' } : 곳)));
      set우편대상(null);
      상세주소로(`multi-detail-addr-${k}`);
    } else {
      setPayData({ ...payData, zonecode: data?.zonecode, addr: 주소, detail_addr: '' });
      상세주소로('order-detail-addr');
    }
    setPostOpen(false);
  };

  // 여러 곳으로 배송 검사에 걸리면 그 자리로 화면을 옮긴다(11/23).
  //   결제수단은 맨 아래라 토스트만으로는 위쪽 어느 배송지가 문제인지 찾아 올라가야 했다.
  //   접혀 있으면 펴고, 문제 칸(받는 사람·연락처·우편번호 검색·보낼 상품)에 커서를 둔다.
  const 여러곳문제보이기 = (자리) => {
    if (!자리) return;
    if (자리.곳 !== undefined) set곳들((prev) => prev.map((곳, i) => (i === 자리.곳 && 곳.접음 ? { ...곳, 접음: false } : 곳)));
    setTimeout(() => {
      const 상자 = document.getElementById(`multi-dest-${자리.곳}`);
      상자?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      const 칸 = !자리.칸 || 자리.칸 === 'items' ? null : document.getElementById(`multi-${자리.칸}-${자리.곳}`);
      칸?.focus?.({ preventScroll: true });
    }, 120);
  };

  // ── 결제 진행 전 공통 검증(포인트·약관) ──
  const guardBeforePay = () => {
    // 이미 접수된 주문이 있으면 다른 결제수단으로 하나 더 만들지 못하게 막는다.
    //
    // 무통장입금·상품권결제는 '수단을 고르는 순간' 주문이 만들어지고 화면에 그대로 머문다.
    // 그 상태에서 카드결제나 포스페이를 누르면 두 번째 주문이 또 생성됐다 —
    // 같은 장바구니로 결제대기 주문이 두 건 쌓이고, 가맹점은 어느 것이 진짜인지 알 수 없다.
    // (수단별 중복 방지는 있었지만 '교차 수단' 차단이 없었다)
    if (Object.keys(createdOrderRef.current).length > 0) {
      toast.error(translate("이미 접수된 주문이 있습니다. 주문내역에서 확인해 주세요."));
      return false;
    }
    if (!agreeAll) {
      toast.error(translate("주문 내용 및 약관에 동의해 주세요."));
      return false;
    }
    // 어느 상품이 문제인지 이름으로 알려준다.
    // 예전엔 백엔드 하드블록이 "구매할 수 없는 상품이 포함되어 있습니다."만 돌려줘
    // 여러 건을 담은 고객은 무엇을 빼야 하는지 알 수 없었다.
    if (unavailable.length > 0) {
      toast.error(makeUnavailableMessage(unavailable));
      return false;
    }
    // 추가상품만 남은 주문은 서버가 거부한다 — 먼저 알린다(걷어내기가 놓친 경우의 마지막 관문).
    if (products.some((p) => Number(p?.addon_line) === 1
        && !products.some((m) => Number(m?.addon_line) !== 1 && m?.id == p?.id && (m?.seller_id ?? 0) == (p?.seller_id ?? 0)))) {
      toast.error(translate('추가상품은 본상품과 함께 주문할 수 있습니다.'));
      return false;
    }
    if (!여러곳 && !payData.addr) {
      toast.error(translate("배송지를 선택하거나 입력해 주세요."));
      return false;
    }
    // 주문 추가 입력항목의 필수 검사는 상품상세(담기·바로구매)에서 이미 지났다.
    // 다만 서식이 나중에 바뀌었거나 예전에 담아 둔 장바구니 줄은 값이 비어 있을 수 있으므로
    // 결제 직전에 한 번 더 본다 — 여기서 막지 않으면 필수 정보 없는 주문이 접수된다.
    //
    // ⚠ 항목은 **줄마다 다르다**. 상품마다 거는 것이라 한 주문에 행사날짜를 묻는 상품과
    //   안 묻는 상품이 섞인다. 예전처럼 몰 설정에서 한 벌만 읽으면 엉뚱한 줄을 검사한다.
    for (const p of products) {
      // ⚠ 공용 헬퍼를 쓴다. 직접 읽으면 본사가 이 기능을 꺼도 상품에 남은 값 때문에
      //   **껐는데 결제가 막히는** 몰이 생긴다(필수 항목이면 여기서 걸린다).
      const 항목 = getOrderFormFields(p);
      if (!항목.length) continue;
      const 빠진항목 = findMissingRequired(항목, p?.order_form_values);
      if (빠진항목) {
        toast.error(translate('{{name}}을(를) 입력해 주세요.', { name: formatLang(빠진항목, 'label', currentLang) }));
        return false;
      }
    }
    if (!user && !payData.password) {
      toast.error(translate("비회원 주문 비밀번호를 입력해 주세요."));
      return false;
    }
    // 확인 칸과 다르면 막는다. 가려서 입력하는 칸이라 오타를 알 방법이 없는데,
    // 이 비밀번호는 비회원이 자기 주문을 찾는 유일한 열쇠다(재발급 수단이 없다).
    // 길이 검사보다 먼저 본다 — 둘 다 틀렸을 때 '자릿수' 만 알려주면 오타를 못 찾는다.
    if (!user && passwordCheck !== payData.password) {
      toast.error(translate("비회원 주문 비밀번호가 일치하지 않습니다."));
      return false;
    }
    if (!user && (payData.password.length < GUEST_PW_MIN || payData.password.length > GUEST_PW_MAX)) {
      // 자릿수를 문장 밖에서 이어붙이지 않고 i18next 보간에 맡긴다 —
      // 언어마다 숫자가 들어가는 자리가 다르다.
      toast.error(translate('비회원 주문 비밀번호는 {{min}}~{{max}}자로 입력해 주세요.', { min: GUEST_PW_MIN, max: GUEST_PW_MAX }));
      return false;
    }
    // 전화번호는 배송 연락·주문 확인의 유일한 수단이라 결제 전에 반드시 성립해야 한다.
    // 입력창에서 숫자·하이픈만 받도록 필터링하지만, 빈 값이나 자릿수 미달은 여기서 막는다.
    if (!isValidPhoneNumber(payData.buyer_phone)) {
      toast.error(translate("구매자 휴대폰번호를 정확히 입력해 주세요."));
      return false;
    }
    // 해외 연락처는 국가번호(+81 …)가 붙어 국내 자릿수 규칙에 안 맞는다 — 국내일 때만 형식을 본다.
    if (!여러곳 && isKR && payData.addr_phone && !isValidPhoneNumber(payData.addr_phone)) {
      toast.error(translate("받는 분 연락처를 정확히 입력해 주세요."));
      return false;
    }
    // thegrazia(74) 해외직구 — 개인통관고유부호가 있어야 통관된다. 서버(pay.ready)도 같은 형식으로 검사하고
    // 회원정보에 저장한다. 회원정보에 이미 있으면 그 값이 채워져 있다.
    if (통관부호필요 && !/^P\d{12}$/.test(통관부호값)) {
      toast.error(translate("개인통관고유부호를 정확히 입력해 주세요. (P로 시작하는 13자리)"));
      return false;
    }
    // 주문자 이름은 주문 확인·배송·CS 의 기준값이다. 비회원은 이 값이 유일한 식별 수단인데
    // 검증이 없어 빈 이름으로 결제까지 갔다(백엔드도 비회원 비밀번호 길이만 봤다).
    if (!user && !String(payData.buyer_name ?? '').trim()) {
      toast.error(translate("주문자 이름을 입력해 주세요."));
      return false;
    }
    // 주소록을 쓰지 않고 직접 입력하는 경우, 받는 분 성함이 비면 송장을 쓸 수 없다.
    if (!여러곳 && directMode && !String(payData.receiver ?? '').trim()) {
      toast.error(translate("받는 분 성함을 입력해 주세요."));
      return false;
    }
    // 주소 자체가 비어 있으면 배송이 불가능하다.
    // 국내는 우편번호 검색을 거쳐야 addr 이 채워지지만, 해외는 전부 직접 입력이라
    // 아무것도 안 쓰고도 결제까지 갈 수 있었다.
    if (!여러곳 && directMode && !String(payData.addr ?? '').trim()) {
      toast.error(translate("배송지 주소를 입력해 주세요."));
      return false;
    }
    // 해외배송이면 나라는 꼭 받는다. 입력 폼이 보이는 경우(비회원·주소록이 빈 회원·직접 입력) 모두 —
    //   예전엔 directMode 일 때만 봐서 비회원은 나라를 비운 채 결제할 수 있었고, 그러면 국내 주소로 판정돼
    //   해외 우편번호(예: 프랑스 63000)에 제주 추가배송비가 붙었다(11/12 점검).
    const 입력폼 = directMode || !(user && (addressContent?.content ?? []).length > 0);
    if (!여러곳 && 입력폼 && !isKR && !String(payData.country_name ?? '').trim()) {
      toast.error(translate("배송 국가를 입력해 주세요."));
      return false;
    }
    // 제주·도서산간 「배송 안 함」 지역(몰 설정) — 결제 전에 막는다. 서버(pay.ready)도 같은 판정으로 거절한다.
    if (!여러곳 && orderTotals.island?.blocked) {
      toast.error(translate(orderTotals.island.region === 'jeju' ? '이 쇼핑몰은 제주 지역으로 배송하지 않습니다. 다른 주소를 선택해 주세요.' : '이 쇼핑몰은 도서산간 지역으로 배송하지 않습니다. 다른 주소를 선택해 주세요.'));
      return false;
    }
    // 포인트 판정은 공용 규칙 한 곳에서 한다(data/point-policy.js).
    //
    // 예전엔 여기서 '최대설정 초과'·'적립형 최소보유'·'보유 부족' 셋을 따로 봤다.
    // 그런데 가맹점이 설정한 '포인트 사용가능 최소 주문금액'은 어디서도 안 걸렸고,
    // 같은 판정이 장바구니 10곳에도 조금씩 다르게 복사돼 있었다.
    // 조건은 포인트를 빼기 전 금액으로 본다 — 뺀 뒤로 보면 스스로 조건을 무너뜨린다.
    const 포인트한도 = 포인트사용상한({
      dns: themeDnsData,
      보유: user?.point,
      주문금액: Number(payData?.amount || 0) + Number(payData?.use_point || 0),
    });
    if (parseFloat(payData.use_point || 0) > 포인트한도.상한) {
      toast.error(translate(포인트한도.이유 || "사용 가능한 포인트를 초과했습니다."));
      return false;
    }
    if (여러곳) {
      // 여러 곳으로 배송 — 배송지·수량 나누기·추가상품·배송 안 함 지역(서버 여러곳주문도 같은 것을 본다)
      const 문제 = 여러곳검사(곳들, products, isValidPhoneNumber);
      if (문제) { toast.error(translate(문제[0], 문제[1])); 여러곳문제보이기(문제[2]); return false; }
      const 막힌곳 = 곳별금액(곳들, products).findIndex((t) => t.island?.blocked);
      if (막힌곳 >= 0) { toast.error(translate('{{n}}번째 배송지: 이 쇼핑몰은 그 지역으로 배송하지 않습니다.', { n: 막힌곳 + 1 })); 여러곳문제보이기({ 곳: 막힌곳, 칸: 'addr' }); return false; }
      if (parseFloat(payData.use_point || 0) > 0) { toast.error(translate('여러 곳으로 배송할 때는 포인트를 사용할 수 없습니다.')); return false; }
    }
    return true;
  };

  // ── 결제수단 선택 (demo-9 selectPayType 이식, sms_pay 제외) ──
  // 무통장입금·상품권처럼 '선택하는 순간 주문이 만들어지는' 결제수단의 중복 생성 방지.
  // 결제수단 카드를 다시 누를 때마다 새 주문이 쌓이던 것을 막는다.
  const createdOrderRef = useRef({});

  // 주문이 만들어졌지만 아직 입금 전인 상태를 마무리한다.
  //
  // 예전엔 apiManager 호출로 끝나서 — 주문번호도 안 알려주고, 장바구니도 그대로고,
  // 어디로도 이동하지 않았다. 고객 입장에선 '접수됐다'는 신호가 전혀 없어
  // 카드를 다시 누르게 되고 그때마다 주문이 하나씩 더 생겼다.
  // 비회원은 주문번호를 못 받았으니 주문조회도 어려웠다.
  const finishPendingOrder = async (pay_data) => {
    if (typeof window !== 'undefined' && window.location.search.includes('buynow')) {
      try { sessionStorage.removeItem('buyNowItem'); } catch (e) { /* noop */ }
    } else {
      await onChangeCartData([]);
    }
    // 결제완료 화면 전달용 — 민감정보는 담지 않는다(수기결제 경로와 동일 규칙).
    const { card_num, card_pw, yymm, auth_num, pay_key, mid, tid, payment_modules, password, ...safe } = pay_data;
    try { sessionStorage.setItem('lastOrder', JSON.stringify(safe)); } catch (e) { /* noop */ }
    // 주문이 접수됐으므로 쓰다 만 내용은 지운다 — 남기면 다음 주문서에 지난 배송지가 뜨다.
    clearOrderDraft();
    toast.success(translate("주문이 접수되었습니다. 입금 확인 후 처리됩니다."));
  };

  const selectPayType = async (item) => {
    if (!guardBeforePay()) return;
    setBuyPayMethod(item?.pay_method); // 클릭한 결제수단 기억(포스페이 수단별 하이라이트)
    if (item?.type == 'card') {
      setBuyType('card');
      setPayData({ ...payData, payment_modules: item });
    } else if (item?.type == 'certification') {
      // 예전엔 setPayLoading(true) 만 하고 되돌리지 않았다. 결제창은 새 창으로 뜨는데
      // 이 화면에는 전체화면 로딩 다이얼로그가 계속 떠 있어서, 결제를 마치거나 취소하고
      // 돌아와도 화면이 잠긴 채였다(백드롭 클릭 말고는 닫을 방법이 없다).
      setPayLoading(true);
      try {
        await onPayProductsByAuth(products.map((p) => ({ ...p })), { ...payData, payment_modules: item }, 'payvery');
      } finally {
        setPayLoading(false);
      }
    } else if (item?.type == 'card_fintree') {
      setBuyType('card_fintree');
      setPayData({ ...payData, payment_modules: item });
    } else if (item?.type == 'certification_fintree') {
      setBuyType('certification_fintree');
      setPayData({ ...payData, payment_modules: item });
    } else if (item?.type == 'virtual_account') {
      setBuyType('virtual_account');
      // 이미 만든 주문이 있으면 다시 만들지 않는다.
      // 예전엔 카드를 누를 때마다 pays/virtual 이 재실행돼 transactions 행이 계속 쌓였다.
      // 화면에 '접수됐다'는 신호가 없어 고객이 반복해서 누르기 쉬웠다.
      if (createdOrderRef.current.virtual_account) {
        setBuyType('virtual_account');
        return;
      }
      const module = _.find(themeDnsData?.payment_modules, { type: 'virtual_account' });
      // ⚠ 계좌 확인을 주문 생성보다 먼저 한다.
      //   예전엔 주문부터 만들고 나서 계좌가 없으면 '무통장입금을 준비중입니다...' 만 띄웠다.
      //   고객은 어디로 입금해야 할지 모르는데 장바구니는 비워졌고, 결제대기 주문만 쌓였다.
      //   입금할 곳이 없으면 주문 자체를 만들지 않는다.
      if (!(module?.virtual_acct_bank && module?.virtual_acct_name && module?.virtual_acct_num)) {
        toast.error(translate("무통장입금 계좌 정보가 등록되어 있지 않습니다. 판매자에게 문의해 주세요."));
        setBuyType(undefined);
        return;
      }
      // makePayData가 배열을 in-place 변형하므로 사본을 넘겨 화면 상태(products)를 보호한다.
      const pay_data = await makePayData(products.map((p) => ({ ...p })), payData);
      delete pay_data.payment_modules;
      const ord_num = makeOrdNum();
      pay_data.ord_num = ord_num;
      pay_data.item_name = pay_data?.products?.length > 1 ? `${pay_data?.products[0]?.order_name} 외 ${pay_data?.products?.length - 1}건` : (pay_data?.products[0]?.order_name || translate('상품'));
      if (module?.virtual_acct_url) {
        const link = module.virtual_acct_url + `?amount=${pay_data?.amount}`;
        const popup = window.open(link, '');
        if (popup) popup.location.href = link;
      }
      const started_at = Date.now();
      const created = await apiManager('pays/virtual', 'create', pay_data);
      if (created) {
        createdOrderRef.current.virtual_account = ord_num;
        await finishPendingOrder(pay_data);
      } else {
        // 금액검증 불일치로 거절됐을 때만 낡은 장바구니 값을 실제로 갱신한다.
        await resyncIfAmountMismatch(started_at, translate("가격이 변경되어 최신 금액으로 갱신했습니다. 금액을 확인하고 다시 시도해 주세요."));
      }
      setPayData(pay_data);
    } else if (item?.type == 'gift_certificate') {
      setBuyType('gift_certificate');
      if (createdOrderRef.current.gift_certificate) {
        setBuyType('gift_certificate');
        return;
      }
      const module = _.find(themeDnsData?.payment_modules, { type: 'gift_certificate' });
      // ⚠ 상품권결제 주소 확인을 주문 생성보다 먼저 한다.
      //   주소가 없으면 결제창도 안 열리고 이 화면에 안내도 없어서, 토스트 하나만 뜨고
      //   화면은 그대로인데 장바구니만 비워졌다(주문은 결제대기로 남는다).
      if (!module?.gift_certificate_url) {
        toast.error(translate("상품권결제 정보가 등록되어 있지 않습니다. 판매자에게 문의해 주세요."));
        setBuyType(undefined);
        return;
      }
      // makePayData가 배열을 in-place 변형하므로 사본을 넘겨 화면 상태(products)를 보호한다.
      const pay_data = await makePayData(products.map((p) => ({ ...p })), payData);
      delete pay_data.payment_modules;
      const ord_num = makeOrdNum();
      pay_data.ord_num = ord_num;
      pay_data.item_name = pay_data?.products?.length > 1 ? `${pay_data?.products[0]?.order_name} 외 ${pay_data?.products?.length - 1}건` : (pay_data?.products[0]?.order_name || translate('상품'));
      if (module?.gift_certificate_url) {
        const link = module.gift_certificate_url + `?amount=${pay_data?.amount}&name=${user?.name ?? ''}&phone_num=${user?.phone_num ?? ''}`;
        const popup = window.open(link, '');
        if (popup) popup.location.href = link;
      }
      const started_at = Date.now();
      const created_gift = await apiManager('pays/gift_certificate', 'create', pay_data);
      if (created_gift) {
        createdOrderRef.current.gift_certificate = ord_num;
        await finishPendingOrder(pay_data);
      } else {
        // 금액검증 불일치로 거절됐을 때만 낡은 장바구니 값을 실제로 갱신한다.
        await resyncIfAmountMismatch(started_at, translate("가격이 변경되어 최신 금액으로 갱신했습니다. 금액을 확인하고 다시 시도해 주세요."));
      }
      setPayData(pay_data);
    } else if (item?.type == 'certification_weroute') {
      setBuyType('certification_weroute');
      // payvery 와 같은 이유 — 로딩 다이얼로그를 반드시 되돌린다.
      setPayLoading(true);
      try {
        await onPayProductsByAuth(products.map((p) => ({ ...p })), { ...payData, payment_modules: item }, 'weroute');
      } finally {
        setPayLoading(false);
      }
    } else if (item?.type == 'card_hecto') {
      setBuyType('card_hecto');
      setPayData({ ...payData, payment_modules: item });
    } else if (item?.type == 'phone_hecto') {
      setBuyType('phone_hecto');
      setPayData({ ...payData, payment_modules: item });
    } else if (item?.type == 'certification_wayup') {
      setBuyType('certification_wayup');
      setPayData({ ...payData, payment_modules: item });
    } else if (item?.type == 'card_payletter') {
      setBuyType('card_payletter');
      setPayData({ ...payData, payment_modules: item }); // 선택만 — 결제는 하단 '결제하기' 버튼에서
    } else if (item?.type == 'auth_forspay') {
      setBuyType('auth_forspay');
      setPayData({ ...payData, payment_modules: item }); // 선택만 — 결제는 하단 '결제하기' 버튼에서
    }
  };

  // 리다이렉트형 결제(포스페이/페이레터): 수단 선택 후 '결제하기'를 눌러야 결제창으로 이동
  const onPaySelectedRedirect = async () => {
    if (!guardBeforePay()) return;
    if (링크문자됨 && 링크번호 && !문자번호인가(링크번호)) {
      toast.error(translate('링크 받을 휴대폰번호를 정확히 입력해 주세요. 문자를 받지 않으려면 비워 두세요.'));
      return;
    }
    const 보낼것 = 링크문자됨 && 링크번호 ? { ...payData, link_phone: 링크번호 } : payData;
    setPayLoading(true);
    const started_at = Date.now();
    // 결제창에서 실패·취소되면 결과 화면 「다시 결제하기」가 이 값으로 주문서를 채운다.
    // 주문번호는 주문이 만들어진 뒤 shop-util 이 단다(stampRetryDraft).
    saveRetryDraft(payData, { addrMode, directMode, sameAsBuyer, selectedAddrId, 여러곳, 곳들, 수량방식: 'base' }, isBuyNow());
    try {
      let result = false;
      if (여러곳) {
        // 여러 곳으로 배송은 포스페이로만(서버도 막는다)
        if (buyType != 'auth_forspay') { toast.error(translate('여러 곳으로 배송은 이 결제수단으로 할 수 없습니다.')); return; }
        // 배송지마다 보낼 줄을 여기서 정해 넘긴다(같은 상품 보내기면 담은 상품 그대로, 나눠 보내기면 나눈 수량)
        result = await onPayProductsByForspayMulti(products.map((p) => ({ ...p })), 보낼것, 곳들.map((곳) => ({ ...곳, 줄: 곳의줄(곳, products) })));
      } else if (buyType == 'auth_forspay') {
        result = await onPayProductsByForspay(products.map((p) => ({ ...p })), 보낼것);
      } else if (buyType == 'card_payletter') {
        result = await onPayProductsByPayletter(products.map((p) => ({ ...p })), payData);
      }
      // 성공하면 결제창으로 이동한다. 실패 사유가 '금액이 바뀌었다'일 때만
      // 안내에 그치지 말고 실제로 최신 정보를 다시 받아 곧바로 재시도할 수 있게 한다.
      // (네트워크 오류·데모 미리보기 차단 등은 재동기화로 해결되지 않는다 — 사유 안내만 남긴다)
      if (!result) {
        // 주문이 안 만들어졌다 — 결제창으로 가지 않았으니 남길 것도 없다.
        clearOrderDraft();
        await resyncIfAmountMismatch(started_at, translate("가격이 변경되어 최신 금액으로 갱신했습니다. 금액을 확인하고 다시 결제해 주세요."));
      }
    } finally {
      setPayLoading(false);
    }
  };

  // 수기 카드결제 확정
  const onPayByHand = async () => {
    if (buyType != 'card') return;
    if (!guardBeforePay()) return;
    if (!payData.card_num || !payData.yymm || String(payData.yymm).length < 5 || !payData.card_pw) {
      toast.error(translate("카드 정보를 정확히 입력해 주세요."));
      return;
    }
    setPayLoading(true);
    const started_at = Date.now();
    // makePayData가 배열을 in-place 변형하므로 사본을 넘겨 화면 상태(products)를 보호한다.
    const result = await onPayProductsByHand(products.map((p) => ({ ...p })), payData);
    setPayLoading(false);
    if (result) {
      // 바로구매면 buyNowItem만 정리(장바구니 유지), 일반 주문이면 장바구니 비움
      if (typeof window !== 'undefined' && window.location.search.includes('buynow')) {
        try { sessionStorage.removeItem('buyNowItem'); } catch (e) { /* noop */ }
      } else {
        await onChangeCartData([]);
      }
      // 결제완료 화면 전달용 — 카드번호/카드비번/만료일/주민번호/PG키 등 민감정보는 저장하지 않는다.
      const { card_num, card_pw, yymm, auth_num, pay_key, mid, tid, payment_modules, ...safe } = result;
      try { sessionStorage.setItem('lastOrder', JSON.stringify(safe)); } catch (e) { /* noop */ }
      // 결제가 끝났으니 쓰다 만 내용은 지운다(finishPendingOrder 와 같은 이유).
      clearOrderDraft();
      toast.success(translate("주문이 완료되었습니다."));
      router.push('/shop/auth/order-complete');
    } else {
      // 서버 금액검증 불일치일 때만 낡은 장바구니 값을 실제로 갱신해 준다.
      // 카드 승인 거절·네트워크 오류는 재동기화 대상이 아니다(사유는 이미 안내됐다).
      await resyncIfAmountMismatch(started_at, translate("가격이 변경되어 최신 금액으로 갱신했습니다. 금액을 확인하고 다시 결제해 주세요."));
    }
  };

  // 화면에 보여줄 금액. 실제 청구(makePayData)와 같은 규칙으로 계산한다.
  // 예전엔 요약 카드가 자체 계산했고, 상품별 배송비가 포함된 합계에 브랜드 배송비를
  // 한 번 더 얹었다. 무료배송 판정 기준도 서로 달라서(화면 '상품가+배송비' / 청구 '상품가만')
  // 배송비 정책을 켠 브랜드에서 고객이 본 금액과 결제되는 금액이 어긋났다.
  // 배송지(payData)를 넘겨 제주·도서산간 추가배송비까지 계산한다(2026-11-12) — makePayData·서버와 같은 규칙.
  // 여러 곳으로 배송이면 배송지마다 계산한 값을 합친다(배송비·무료배송·제주 추가비가 배송지별).
  const 곳금액 = 여러곳 ? 곳별금액(곳들, products) : null;
  const orderTotals = 여러곳
    ? 곳금액.reduce((합, t) => ({
        ...합,
        merchTotal: 합.merchTotal + t.merchTotal,
        delivery: 합.delivery + t.delivery,
        shipActive: 합.shipActive || t.shipActive,
        amount: 합.amount + t.amount,
        island: { fee: 합.island.fee + (Number(t.island?.fee) || 0), region: 합.island.region === 'jeju' || t.island?.region === 'jeju' ? 'jeju' : (t.island?.region !== 'normal' ? t.island?.region : 합.island.region), blocked: 합.island.blocked || !!t.island?.blocked },
      }), { merchTotal: 0, delivery: 0, shipActive: false, usedPoint: 0, amount: 0, island: { fee: 0, region: 'normal', blocked: false } })
    : calcOrderTotals(products, payData?.use_point, payData);
  // 요약 세 곳(상품 목록 아래 · 결제수단 패널 · 오른쪽 요약)이 **같은 값**을 받는다 —
  // 각자 계산하면 언젠가 서로 다른 금액을 보여 준다.
  // 상품 목록(상품명·옵션)은 요약에 넣지 않는다 — 상품 카드 한 곳에만 둔다(2026-09-11 사장님 결정, 안 A).
  // 옵션은 「옵션·추가상품」 금액 한 줄로 따로 보인다(orderAmountBreakdown 주석).
  // 여러 곳으로 배송이면 배송지별 수량을 모두 합친 줄로 센다(위 상품 목록은 한 곳당 수량을 그대로 보인다)
  const 금액나눔 = orderAmountBreakdown(여러곳 ? 합친줄(곳들, products) : products);
  const 곳요약 = 여러곳 ? 수량요약(곳들, products) : null;
  const 배송정책값 = 배송정책();
  const 요약 = {
    goods: 금액나눔.goods,
    options: 금액나눔.options,
    count: 금액나눔.count,
    discount: 금액나눔.discount,
    // 할인 전 총액(상품금액 + 옵션). 사이드바가 배송비를 스스로 계산할 때만 쓰는 값이다(주문서는 배송비를 넘긴다).
    subtotal: 금액나눔.goods + 금액나눔.options,
    // '주문당 1회 · 5만원 이상 무료' — 표 아래에 홀로 두지 않고 배송비 값 바로 곁에 적는다
    배송비안내: 여러곳 ? translate('배송비는 배송지마다 따로 계산됩니다.') : orderTotals.shipActive
      ? [translate('배송비는 주문당 1회 부과됩니다.'),
         배송정책값.freeMin > 0 ? translate('{{amount}} 이상 무료배송', { amount: commarNumberWithUnit(배송정책값.freeMin, currentLang?.value) }) : '']
        .filter(Boolean).join(' ')
      : '',
  };

  // 결제수단 — 처음엔 몰 설정 응답(3분 캐시 + 포스페이 대분류 5분 저장)으로 그리고,
  // 주문서가 열리면 포스페이에 '지금' 확인한 목록(/api/shop/payment-methods)으로 갈아 끼운다.
  // 그 사이 포스페이에서 꺼진 대분류(예: 계좌이체)를 손님이 눌러 결제창에서 실패하던 것을 막는다(2026-10-15).
  // 확인이 실패하거나 느리면(서버가 2.5초에서 끊는다) 처음 목록을 그대로 쓴다.
  const [최신결제수단, set최신결제수단] = useState(null);
  useEffect(() => {
    let 살아있음 = true;
    apiShop('payment-methods', 'get', {})
      .then((list) => { if (살아있음 && Array.isArray(list)) set최신결제수단(list); })
      .catch(() => {});
    return () => { 살아있음 = false; };
  }, []);
  const 모든결제수단 = (최신결제수단 ?? themeDnsData?.payment_modules ?? []).filter((m) => m?.type != 'sms_pay');
  // 여러 곳으로 배송 — 기본 켜짐(사장님 2026-11-20). 몰 설정에서 끈 몰(multi_ship=0)이 아니고 포스페이가 있을 때(서버도 같은 조건)
  const 여러곳가능 = ![0, '0', false, 'false'].includes(themeDnsData?.setting_obj?.multi_ship) && 모든결제수단.some((m) => m?.type == 'auth_forspay');
  const paymentModules = 여러곳 ? 모든결제수단.filter((m) => m?.type == 'auth_forspay') : 모든결제수단;
  // 이미 고른 수단이 새 목록에서 빠졌으면 선택을 푼다 — 사라진 수단으로 결제하기가 남지 않게.
  useEffect(() => {
    if (!최신결제수단 || !buyType) return;
    const 남아있음 = 최신결제수단.some((m) => m?.type == buyType && (buyType != 'auth_forspay' || m?.pay_method == buyPayMethod));
    if (!남아있음) { setBuyType(undefined); setBuyPayMethod(undefined); }
  }, [최신결제수단]);
  const addressList = addressContent?.content || [];
  const isMember = !!user;

  // ── 고른 결제수단 **바로 아래** 에 붙는 패널 ──────────────────────────────
  //
  // [왜 — 가맹점 요청 2026-09-08 「결제수단 선택 후 결제하기가 너무 밑에 있어 헷갈림」]
  // 포스페이·페이레터는 수단을 고른 뒤 「결제하기」 를 눌러야 하는데, 그 버튼이 오른쪽 요약 카드에 있었다.
  // 휴대폰에서는 요약 카드가 결제수단 7개 **아래** 로 내려가서, 신용카드를 누른 손님은
  // 화면에 아무 변화가 없다고 느끼고(테두리만 바뀐다) 다음에 뭘 해야 할지 몰랐다.
  // 수기결제 입력란·무통장 안내도 목록 끝에 붙어 있어 고른 수단과 멀었다.
  //
  // 고른 수단 바로 밑에 「주문 요약정보(총액·할인·배송비·총 결제금액) + 다음 동작(결제하기 / 입력란 / 안내)」 을
  // 붙인다. 요청서의 예시 그림이 정확히 이 순서다: 신용카드 → 주문 요약정보 → 선택한 결제수단·결제하기 → 나머지 수단.
  // 결제 로직은 그대로다 — 자리만 옮겼다.
  //
  // [PC 와 휴대폰을 나눈다 — 2026-09-11 사장님 결정]
  // 이 요청은 사실상 휴대폰 문제였다(요청서 캡처도 휴대폰 화면). 휴대폰에서는 오른쪽 상자가 결제수단 목록
  // 아래로 떨어져 금액과 결제하기가 멀었다. PC 는 오른쪽 상자가 스크롤을 따라다녀서 그런 문제가 없다.
  // 그래서 PC 는 장바구니와 같은 두 칸 — 오른쪽 상자에서 금액을 보고 결제한다(아마존·가맹점 예시와 같은 구성).
  // 이 패널의 요약·결제하기는 **휴대폰에서만** 보이고, PC 에서는 입력란(수기결제 등)만 남는다.
  // 같은 금액이 PC 에서 패널과 오른쪽 상자에 나란히 두 번 보이던 것이 이것으로 없어진다.
  const 패널있는수단 = ['card', 'virtual_account', 'gift_certificate', 'card_fintree', 'certification_fintree',
    'card_hecto', 'phone_hecto', 'certification_wayup', 'card_payletter', 'auth_forspay'];
  const 고른수단이름 = () => _.find(paymentModules, (m) => m?.type == buyType && (buyType != 'auth_forspay' || m?.pay_method == buyPayMethod))?.title || '-';
  // 결제창으로 넘어가는 결제수단(포스페이/페이레터) — 입력란 없이 「결제하기」 로 결제창을 연다
  const 리다이렉트형 = buyType == 'auth_forspay' || buyType == 'card_payletter';
  // 링크결제는 결제창이 아니라 결제 링크를 보여 주는 화면으로 간다(PayLinkView)
  const 링크결제임 = buyType == 'auth_forspay' && buyPayMethod == 'link';
  // 링크를 문자로도 보내 준다. 번호는 구매자 휴대폰을 따라가다가, 손님이 고치면(비우는 것도) 그 값을 쓴다.
  const 링크문자됨 = 링크결제임 && paymentModules?.some((m) => m?.type == 'auth_forspay' && m?.pay_method == 'link' && m?.sms);
  const 링크번호 = 링크번호직접 ?? (문자번호인가(payData.buyer_phone) ? payData.buyer_phone : '');
  // 「선택한 결제수단 + 결제하기」 는 한 곳에서 만든다 — 휴대폰은 패널, PC 는 오른쪽 상자가 쓴다(둘 중 하나만 보인다)
  const 결제하기버튼 = () => (
    <>
      <Typography variant="body2" sx={{ mb: 1, textAlign: 'center' }}>{translate('선택한 결제수단:')}{' '}<b>{translate(고른수단이름())}</b></Typography>
      {링크문자됨 && (
        <TextField fullWidth size="small" type="tel" sx={{ mt: 1, mb: 1.5 }} label={translate('링크 받을 휴대폰번호')} value={링크번호}
          placeholder="010-1234-5678" onChange={(e) => set링크번호직접(sanitizePhoneInput(e.target.value))}
          helperText={translate('이 번호로 결제 링크를 문자로 보냅니다. 다른 분이 결제하면 그분 번호를 적어 주세요. 비워 두면 문자를 보내지 않습니다.')}
          FormHelperTextProps={{ sx: { mx: 0.25, wordBreak: 'keep-all' } }} />
      )}
      <Button fullWidth variant="contained" size="large" disabled={payLoading}
        onClick={() => setModal({
          func: () => { onPaySelectedRedirect(); },
          icon: 'ion:card-outline',
          title: translate(링크결제임 ? '결제 링크를 받으시겠습니까?' : '결제를 진행하시겠습니까?'),
        })}>{translate(링크결제임 ? '결제 링크 받기' : '결제하기')}</Button>
    </>
  );
  const 결제수단패널 = () => (
    // 포스페이·페이레터는 PC 에서 패널에 남는 것이 없다(결제하기가 오른쪽 상자에 있다) — 빈 점선 상자를 안 그린다
    <Box sx={{ mt: 1.5, p: 2, borderRadius: 1, border: '1px dashed', borderColor: 'primary.main', display: { xs: 'block', md: 리다이렉트형 ? 'none' : 'block' } }}>
      {/* 휴대폰 전용 — 주문 요약정보 + 결제하기 */}
      <Box sx={{ display: { xs: 'block', md: 'none' } }}>
        <Typography variant="subtitle2" sx={{ mb: 1 }}>{translate('주문 요약정보')}</Typography>
        {/* 값은 상품 목록 아래·사이드바와 같은 것을 받는다 — 세 곳이 서로 다른 금액을 보이면 안 된다 */}
        <CheckoutTotalsBrief dense
          goods={요약.goods}
          options={요약.options}
          count={요약.count}
          discount={요약.discount}
          shipping={orderTotals.delivery}
          shipActive={orderTotals.shipActive}
          usedPoint={orderTotals.usedPoint}
          total={orderTotals.amount}
          island={orderTotals.island}
        />
        {/* 리다이렉트형(포스페이/페이레터) — 여기서 결제창으로 간다 */}
        {리다이렉트형 && <Box sx={{ mt: 2 }}>{결제하기버튼()}</Box>}
      </Box>
      {/* 카드 수기결제 입력 */}
      {buyType == 'card' && (
        <Box>
          <Stack spacing={2}>
            <Cards cvc={''} focused={undefined} expiry={payData.yymm} name={payData.buyer_name} number={payData.card_num} />
            <TextField size="small" label={translate('카드 번호')} value={payData.card_num} placeholder="0000 0000 0000 0000"
              onChange={(e) => setPayData({ ...payData, card_num: formatCreditCardNumber(e.target.value, Payment) })} />
            <TextField size="small" label={translate('카드 사용자명')} value={payData.buyer_name}
              inputProps={{ maxLength: 이름최대 }} onChange={(e) => setPayData({ ...payData, buyer_name: e.target.value })} />
            <TextField size="small" label={translate('만료일')} value={payData.yymm} inputProps={{ maxLength: '5' }}
              onChange={(e) => setPayData({ ...payData, yymm: formatExpirationDate(e.target.value, Payment) })} />
            <PasswordField size="small" label={translate('카드비밀번호 앞 두자리')} value={payData.card_pw} inputProps={{ maxLength: '2' }}
              onChange={(e) => setPayData({ ...payData, card_pw: e.target.value })} />
            <TextField size="small" label={translate('구매자 휴대폰번호')} value={payData.buyer_phone}
              inputMode="tel" placeholder="010-1234-5678"
              onChange={(e) => setPayData({ ...payData, buyer_phone: sanitizePhoneInput(e.target.value) })} />
            <TextField size="small" label={translate('주민번호 또는 사업자등록번호')} value={payData.auth_num}
              onChange={(e) => setPayData({ ...payData, auth_num: e.target.value })} />
            <Button variant="contained" size="large" onClick={() => setModal({
              func: () => { onPayByHand(); }, icon: 'ion:card-outline', title: translate('정말로 결제 하시겠습니까?'),
            })}>{translate('결제하기')}</Button>
          </Stack>
        </Box>
      )}

      {/* 무통장/가상계좌 안내 */}
      {buyType == 'virtual_account' && (
        <Box>
          {(() => {
            const m = _.find(themeDnsData?.payment_modules, { type: 'virtual_account' });
            return (m?.virtual_acct_bank && m?.virtual_acct_name && m?.virtual_acct_num) ? (
              <Stack spacing={1}>
                <Typography variant="body2">{translate('은행')} : {m.virtual_acct_bank}</Typography>
                <Typography variant="body2">{translate('예금주')} : {m.virtual_acct_name}</Typography>
                <Typography variant="body2">{translate('계좌번호')} : {m.virtual_acct_num}</Typography>
                {/* 주문번호를 보여준다. 예전엔 알려주지 않아 비회원은 주문조회조차 못 했다. */}
                {payData?.ord_num && (
                  <Typography variant="body2" sx={{ fontWeight: 700 }}>{translate('주문번호')} : {payData.ord_num}</Typography>
                )}
                <Typography variant="body2" sx={{ color: 'text.secondary' }}>{translate('입금 후 1일 안에 구매처리됩니다.')}</Typography>
              </Stack>
            ) : <Typography variant="body2">{translate('무통장입금을 준비중입니다...')}</Typography>;
          })()}
        </Box>
      )}

      {/* 상품권결제 안내.
          예전엔 이 블록이 아예 없었다. 상품권결제를 고르면 주문만 만들어지고
          토스트 하나 뜬 뒤 화면은 그대로였다 — 장바구니는 비워졌는데 고객은
          무엇을 해야 하는지 알 수 없었고, 결제창 팝업이 차단되면 완전히 막혔다. */}
      {buyType == 'gift_certificate' && (
        <Box>
          <Stack spacing={1}>
            <Typography variant="body2">{translate('상품권결제 창에서 결제를 완료해 주세요.')}</Typography>
            {payData?.ord_num && (
              <Typography variant="body2" sx={{ fontWeight: 700 }}>{translate('주문번호')} : {payData.ord_num}</Typography>
            )}
            {(() => {
              const m = _.find(themeDnsData?.payment_modules, { type: 'gift_certificate' });
              // 팝업이 차단되면 위에서 연 창이 안 뜬다. 직접 열 수 있는 링크를 남긴다.
              return m?.gift_certificate_url ? (
                <Button
                  variant="outlined"
                  size="small"
                  sx={{ alignSelf: 'flex-start' }}
                  onClick={() => {
                    const link = m.gift_certificate_url
                      + `?amount=${payData?.amount}&name=${user?.name ?? ''}&phone_num=${user?.phone_num ?? ''}`;
                    window.open(link, '');
                  }}>{translate('결제창 다시 열기')}</Button>
              ) : null;
            })()}
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>{translate('결제 확인 후 구매처리됩니다.')}</Typography>
          </Stack>
        </Box>
      )}

      {/* 핀트리 카드결제 */}
      {buyType == 'card_fintree' && (
        <Box>
          <Typography variant="subtitle1" sx={{ mb: 1 }}>{translate(payData?.payment_modules?.title || '')}</Typography>
          <Stack spacing={2}>
            <Cards cvc={''} focused={undefined} expiry={payData.yymm} name={payData.buyer_name} number={payData.card_num} />
            <TextField size="small" label={translate('카드 번호')} value={payData.card_num} placeholder="0000 0000 0000 0000"
              onChange={(e) => setPayData({ ...payData, card_num: formatCreditCardNumber(e.target.value, Payment) })} />
            <TextField size="small" label={translate('카드 사용자명')} value={payData.buyer_name}
              inputProps={{ maxLength: 이름최대 }} onChange={(e) => setPayData({ ...payData, buyer_name: e.target.value })} />
            <TextField size="small" label={translate('만료일')} value={payData.yymm} inputProps={{ maxLength: '5' }}
              onChange={(e) => setPayData({ ...payData, yymm: formatExpirationDate(e.target.value, Payment) })} />
            <PasswordField size="small" label={translate('카드비밀번호 앞 두자리')} value={payData.card_pw} inputProps={{ maxLength: '2' }}
              onChange={(e) => setPayData({ ...payData, card_pw: e.target.value })} />
            <TextField size="small" label={translate('구매자 휴대폰번호')} value={payData.buyer_phone}
              inputMode="tel" placeholder="010-1234-5678"
              onChange={(e) => setPayData({ ...payData, buyer_phone: sanitizePhoneInput(e.target.value) })} />
            <TextField size="small" label={translate('주민번호 또는 사업자등록번호')} value={payData.auth_num}
              onChange={(e) => setPayData({ ...payData, auth_num: e.target.value })} />
            <PayProductsByHandFintree props={[products, payData]} />
          </Stack>
        </Box>
      )}

      {buyType == 'certification_fintree' && (
        <Box><PayProductsByAuthFintree props={[products, payData]} /></Box>
      )}
      {buyType == 'card_hecto' && (
        <Box><PayProductsByAuthHecto props={[products, payData]} /></Box>
      )}
      {buyType == 'phone_hecto' && (
        <Box><PayProductsByPhoneHecto props={[products, payData]} /></Box>
      )}
      {buyType == 'certification_wayup' && (
        <Box><PayProductsByAuthWayup props={[products, payData]} /></Box>
      )}
  </Box>
  );

  return (
    <>
      <Dialog open={payLoading} onClose={() => setPayLoading(false)}
        PaperProps={{ style: { background: 'transparent', overflow: 'hidden', boxShadow: 'none' } }}>
        <CircularProgress />
      </Dialog>
      <DialogAddAddress addAddressOpen={addAddressOpen} setAddAddressOpen={setAddAddressOpen} onAddAddress={onAddAddress} />
      <DialogAddAddress addAddressOpen={updateAddressOpen} setAddAddressOpen={setUpdatedAddressOpen}
        onAddAddress={onAddAddress} type={'update'} id={addressID} onDeleteAddress={onDeleteAddress} />
      <Dialog open={postOpen} onClose={() => { setPostOpen(false); set우편대상(null); }} disableRestoreFocus
        fullScreen={typeof window !== 'undefined' && window.innerWidth < 700}
        PaperProps={{ style: { width: typeof window !== 'undefined' && window.innerWidth >= 700 ? '600px' : '100%', maxWidth: '100%' } }}>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', px: 2, py: 1.25, borderBottom: '1px solid #eee' }}>
          <Box sx={{ fontWeight: 700 }}>{translate('우편번호 검색')}</Box>
          <Button size="small" color="inherit" onClick={() => { setPostOpen(false); set우편대상(null); }}>{translate('닫기')}</Button>
        </Box>
        <PostcodeBox onComplete={onCompletePost} />
      </Dialog>

      <Wrappers>
        <Title style={{ marginBottom: '1.5rem' }}>{translate('주문 / 결제')}</Title>
        {products.length == 0 ? (
          <Card sx={{ p: 2 }}>
            <EmptyContent title={translate('주문할 상품이 없습니다.')} description={translate("장바구니에 상품을 담아 주세요.")}
              img="/assets/illustrations/illustration_empty_cart.svg" />
          </Card>
        ) : (
          <Grid container spacing={3}>
            {/* ── 좌: 주문 정보 ── */}
            <Grid item xs={12} md={8}>
              {/* 주문상품 — 카드 제목(「주문 상품」)은 두지 않는다(2026-09-09 사장님 결정).
                  PC 는 바로 아래 '상품·옵션·가격·수량·총액' 줄이, 휴대폰은 카드 안 라벨이 제목 노릇을 하고
                  바로 위에 「주문 / 결제」 페이지 제목이 있다. 제목까지 두면 머리만 둘이 겹친다. */}
              <Card sx={{ mb: 3 }}>
                {unavailable.length > 0 && (
                  // 토스트는 사라지므로, 결제가 막힌 이유는 화면에 계속 남겨 둔다.
                  <Box sx={{ mx: 2, mb: 1, p: 1.5, borderRadius: 1, bgcolor: 'error.lighter' }}>
                    <Typography variant="body2" sx={{ color: 'error.main' }}>
                      {makeUnavailableMessage(unavailable)}
                    </Typography>
                  </Box>
                )}
                <CheckoutCartProductList
                  products={products}
                  onDelete={onDelete}
                  onDecreaseQuantity={onDecreaseQuantity}
                  onIncreaseQuantity={onIncreaseQuantity}
                  onChangeQuantity={onChangeQuantity}
                  showShippingNote={false}
                  perPlace={여러곳}
                />
                {/* 여러 곳으로 배송이면 위 표의 수량은 한 곳당 수량이다 — 몇 개가 결제되는지 곱하기로 바로 보인다(11/28) */}
                {곳요약 && (
                  <Typography variant="body2" sx={{ display: 'block', color: 'primary.main', fontWeight: 600, px: 3, pt: 0.5, pb: 2, wordBreak: 'keep-all' }}>
                    {곳요약.따로 === 0
                      // 좁은 화면에서 「상품 / 12개」처럼 끊기지 않게 「× …」「= …」 조각은 묶는다(줄은 조각 사이에서만 바뀐다)
                      ? translate('여러 곳으로 배송: 한 곳당 {{each}}개씩 × 배송지 {{n}}곳 = 상품 {{count}}개', { each: 곳요약.한곳, n: 곳요약.곳수, count: 곳요약.모두 })
                        .split(/ (?=[×=] )/).map((조각, j) => (j === 0 ? <span key={j}>{조각}</span>
                          : <span key={j}> <Box component="span" sx={{ whiteSpace: 'nowrap' }}>{조각}</Box></span>))
                      : translate('여러 곳으로 배송: 위 수량은 한 곳당 수량이고, 수량을 다르게 정한 배송지를 더해 모두 상품 {{count}}개입니다.', { count: 곳요약.모두 })}
                  </Typography>
                )}
                {/* 상품 목록 바로 아래 금액 요약 — 가맹점 요청(2026-09-08) 「주문내역 하단에 최종결제금액 안내」.
                    휴대폰에서는 사이드바 요약이 결제수단 목록 아래로 내려가 얼마인지 한참 뒤에야 보였다.
                    상품 목록(items)은 안 넘긴다 — 바로 위 표와 겹친다.
                    ⚠ 휴대폰 전용이다(2026-09-11 사장님 결정). PC 는 오른쪽 상자가 표 바로 옆 같은 높이에서 같은 금액을
                    보여 줘서, 여기까지 두면 같은 숫자가 나란히 두 번 보였다. */}
                <Box sx={{ display: { xs: 'block', md: 'none' } }}>
                  <CheckoutTotalsBrief
                    shippingNote={요약.배송비안내}
                    goods={요약.goods}
                    options={요약.options}
                    count={요약.count}
                    discount={요약.discount}
                    shipping={orderTotals.delivery}
                    shipActive={orderTotals.shipActive}
                    usedPoint={orderTotals.usedPoint}
                    total={orderTotals.amount}
                    island={orderTotals.island}
                  />
                </Box>
              </Card>

              {/* 주문자 정보 */}
              <Card sx={{ mb: 3 }}>
                <CardHeader title={translate('주문자 정보')} subheader={isMember ? translate("계정 정보가 자동 표시됩니다.") : translate("비회원 주문 정보를 입력해 주세요.")} />
                <CardContent>
                  {isMember ? (
                    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                      <TextField fullWidth size="small" label={translate('이름')} value={user?.name ?? user?.nickname ?? ''} InputProps={{ readOnly: true }} />
                      {/* 계정에 저장된 휴대폰이 있으면 읽기전용으로 보여주고,
                          없는 계정(구 데이터·개발자 생성 계정 등)은 직접 입력받는다.
                          읽기전용 고정이면 번호 없는 회원이 결제를 진행할 방법이 없다. */}
                      {user?.phone_num ? (
                        <TextField fullWidth size="small" label={translate('휴대폰')} value={user?.phone_num} InputProps={{ readOnly: true }} />
                      ) : (
                        <TextField fullWidth size="small" label={translate('휴대폰')} value={payData.buyer_phone}
                          inputMode="tel" placeholder="010-1234-5678"
                          helperText={translate("계정에 등록된 번호가 없어 직접 입력이 필요합니다.")}
                          onChange={(e) => setPayData({ ...payData, buyer_phone: sanitizePhoneInput(e.target.value) })} />
                      )}
                      {통관부호필요 &&
                        <TextField fullWidth size="small" label={translate('개인통관고유부호')} value={통관부호값}
                          placeholder="P123456789012" inputProps={{ maxLength: 13 }}
                          error={!!통관부호값 && !/^P\d{12}$/.test(통관부호값)}
                          helperText={translate("해외직구 통관에 필요합니다. 입력한 번호는 회원정보에 저장됩니다.")}
                          onChange={(e) => setPayData({ ...payData, unipass: e.target.value.replace(/\s/g, '').toUpperCase() })} />}
                    </Stack>
                  ) : (
                    <Stack spacing={2}>
                      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                        <TextField fullWidth size="small" label={translate('이름')} value={payData.buyer_name}
                          inputProps={{ maxLength: 이름최대 }} onChange={(e) => setPayData({ ...payData, buyer_name: e.target.value })} />
                        <TextField fullWidth size="small" label={translate('휴대폰')} value={payData.buyer_phone}
                          inputMode="tel" placeholder="010-1234-5678"
                          onChange={(e) => setPayData({ ...payData, buyer_phone: sanitizePhoneInput(e.target.value) })} />
                      </Stack>
                      {/* DB 컬럼이 varchar(8) 이었는데 여기 maxLength 가 20 이라
                          9자 이상 입력하면 주문 INSERT 가 'Data too long' 으로 실패했다.
                          컬럼을 넉넉히 넓히고(마이그레이션), 입력은 6~16자로 안내·제한한다. */}
                      <PasswordField fullWidth size="small"
                        label={translate('비회원 주문 비밀번호 (주문조회 시 사용)')}
                        value={payData.password} inputProps={{ maxLength: GUEST_PW_MAX }}
                        error={!!payData.password && payData.password.length < GUEST_PW_MIN}
                        helperText={translate('{{min}}~{{max}}자로 입력해 주세요. 주문조회 시 필요하니 꼭 기억해 두세요.', { min: GUEST_PW_MIN, max: GUEST_PW_MAX })}
                        onChange={(e) => setPayData({ ...payData, password: e.target.value })} />
                      {/* 확인 칸. 가맹점 요청(2026-08-24) — 회원가입 화면에는 있는데 여기만 없었다.
                          가려서 입력하는 칸이라 오타를 알 방법이 없고, 이 비밀번호는
                          **비회원이 자기 주문을 찾는 유일한 열쇠**다. 틀리면 주문조회도
                          취소요청도 영영 못 한다(재발급 수단이 없다). 그래서 한 번 더 받는다.
                          ⚠ 이 값은 payData 에 넣지 않는다 — 화면에서만 쓰고 서버로도, 초안으로도 안 나간다. */}
                      <PasswordField fullWidth size="small"
                        label={translate('비회원 주문 비밀번호 확인')}
                        value={passwordCheck} inputProps={{ maxLength: GUEST_PW_MAX }}
                        error={!!passwordCheck && passwordCheck !== payData.password}
                        helperText={!!passwordCheck && passwordCheck !== payData.password
                          ? translate('비밀번호가 일치하지 않습니다.')
                          : translate('확인을 위해 한 번 더 입력해 주세요.')}
                        onChange={(e) => setPasswordCheck(e.target.value)} />
                    </Stack>
                  )}
                </CardContent>
              </Card>

              {/* 배송지 */}
              <Card sx={{ mb: 3 }}>
                <CardHeader title={translate('배송지')}
                  action={!여러곳 && isMember && addressList.length > 0 ? (
                    <Button size="small" variant="soft"
                      startIcon={<Iconify icon={directMode ? 'eva:list-fill' : 'eva:edit-2-fill'} />}
                      onClick={() => setDirectMode(!directMode)}>
                      {directMode ? translate("주소록에서 선택") : translate("직접 입력")}
                    </Button>
                  ) : null} />
                <CardContent>
                  {/* 한 곳 / 여러 곳 고르기. 처음엔 작은 체크칸이었는데 「주문자와 동일」 같은 보조 옵션처럼 보여
                      지나치기 쉽고 휴대폰에서 누르기 작았다(사장님 11/20) — 배송지 칸 맨 위에 꽉 찬 너비의 두 단추로 둔다. */}
                  {/* 되살린 「여러 곳」 상태인데 그사이 몰에서 꺼졌으면(여러곳가능=false) 단추가 사라져 한 곳으로 돌아갈 수 없었다 —
                      켜져 있는 동안은 단추를 계속 보인다 */}
                  {(여러곳가능 || 여러곳) && (
                    <Box sx={{ mb: 2.5 }}>
                      <ToggleButtonGroup exclusive fullWidth color="primary" value={여러곳 ? 'multi' : 'one'}
                        onChange={(e, v) => {
                          if (!v) return;
                          const 켬 = v === 'multi';
                          if (켬 === 여러곳) return;
                          set여러곳(켬);
                          if (켬) {
                            // 여러 곳 배송은 국내만이다. 해외 배송지를 고른 채 켜면 외국 주소가 1번 배송지로 들어갔다 — 받는 분·연락처만 옮긴다
                            set곳들(처음곳들(isKR ? payData : { receiver: payData?.receiver, addr_phone: payData?.addr_phone }));
                            켜기전주소방식.current = addrMode;
                            setAddrMode('KR');
                            if (Number(payData?.use_point) > 0) setPayData({ ...payData, use_point: 0 });
                            if (buyType && buyType != 'auth_forspay') { setBuyType(undefined); setBuyPayMethod(undefined); }
                          } else {
                            // 한 곳 배송 칸에 남아 있는 주소(해외일 수 있다)와 국내/해외가 어긋나지 않게 켜기 전 방식으로
                            setAddrMode(켜기전주소방식.current ?? (isDomestic(payData?.country_code) ? 'KR' : 'OVERSEAS'));
                          }
                        }}>
                        <ToggleButton value="one" sx={{ minHeight: 52, gap: 0.75, wordBreak: 'keep-all', lineHeight: 1.3 }}>
                          <Iconify icon="eva:pin-outline" width={20} sx={{ flexShrink: 0 }} />
                          {translate('한 곳으로 배송')}
                        </ToggleButton>
                        <ToggleButton value="multi" sx={{ minHeight: 52, gap: 0.75, wordBreak: 'keep-all', lineHeight: 1.3 }}>
                          {/* 이름에서 「(선물 등)」을 뺐다(11/21 팀장 통화) — 선물 상자 아이콘도 함께 뺌 */}
                          <Iconify icon="eva:share-outline" width={20} sx={{ flexShrink: 0 }} />
                          {translate('여러 곳으로 배송')}
                        </ToggleButton>
                      </ToggleButtonGroup>
                      {여러곳 && !여러곳가능 && (
                        <Typography variant="caption" sx={{ color: 'error.main', display: 'block', mt: 0.75, wordBreak: 'keep-all' }}>
                          {translate('이 쇼핑몰에서는 여러 곳으로 배송할 수 없습니다.')}
                        </Typography>
                      )}
                      {!여러곳 && (
                        <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mt: 0.75, wordBreak: 'keep-all' }}>
                          {translate('받는 분이 여럿이면 한 번 결제로 최대 {{n}}곳까지 보낼 수 있습니다.', { n: 최대곳 })}
                        </Typography>
                      )}
                    </Box>
                  )}
                  {여러곳 ? (
                    <MultiShipEditor products={products} 곳들={곳들} set곳들={set곳들} isValidPhone={isValidPhoneNumber}
                      addressList={addressList}
                      on우편번호={(k) => { set우편대상(k); setPostOpen(true); }} />
                  ) : isMember && addressList.length > 0 && !directMode ? (
                    <Stack spacing={1.5}>
                      {addressList.map((item, idx) => (
                        <Paper key={idx} variant="outlined"
                          sx={{ p: 2, cursor: 'pointer', borderColor: selectedAddrId == item?.id ? 'primary.main' : 'divider', borderWidth: selectedAddrId == item?.id ? 2 : 1 }}
                          onClick={() => onSelectAddress(item)}>
                          <Stack direction="row" alignItems="center" justifyContent="space-between">
                            <Box>
                              <Stack direction="row" alignItems="center" spacing={1}>
                                <Typography variant="subtitle2">{item?.receiver || item?.addr}</Typography>
                                {!!item?.is_default && <Label color="info">{translate('기본')}</Label>}
                              </Stack>
                              <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                                {/* 해외 배송지는 도시·주·국가까지 보여야 어디로 가는 주소인지 알 수 있다.
                                    국내는 지금까지처럼 도로명주소 + 상세주소만 붙인다. */}
                                {isDomestic(item?.country_code)
                                  ? `${item?.addr ?? ''} ${item?.detail_addr ?? ''}`
                                  : formatOverseasAddress(item)}
                              </Typography>
                              {item?.phone && <Typography variant="body2" sx={{ color: 'text.secondary' }}>{item?.phone}</Typography>}
                            </Box>
                            <Stack direction="row" spacing={1}>
                              <Button size="small" variant={selectedAddrId == item?.id ? 'contained' : 'outlined'}
                                onClick={(e) => { e.stopPropagation(); onSelectAddress(item); }}>{translate('선택')}</Button>
                              <Button size="small" color="inherit" variant="outlined"
                                onClick={(e) => { e.stopPropagation(); onUpdateAddress(item?.id); }}>{translate('수정')}</Button>
                              <Button size="small" color="inherit" variant="outlined"
                                onClick={(e) => { e.stopPropagation(); onDeleteAddress(item?.id); }}>{translate('삭제')}</Button>
                            </Stack>
                          </Stack>
                        </Paper>
                      ))}
                      <Button size="small" variant="soft" startIcon={<Iconify icon="eva:plus-fill" />}
                        onClick={() => setAddAddressOpen(true)} sx={{ alignSelf: 'flex-start' }}>{translate('주소록에 배송지 추가')}</Button>
                    </Stack>
                  ) : (
                    <Stack spacing={2}>
                      {/* 국내/해외 전환.
                          주소록 다이얼로그(DialogAddAddress)에는 넣었는데 이 직접입력 폼에는 없었다.
                          비회원은 주소록 자체가 없어서, 여기 없으면 **해외 주문을 넣을 방법이 아예 없다**. */}
                      <ToggleButtonGroup
                        exclusive size="small"
                        value={addrMode}
                        onChange={(e, v) => {
                          if (!v) return;
                          // 전환하면 이전 방식으로 채운 주소를 비운다 — 국내 도로명주소가
                          // 해외 주문에 그대로 남아 나가는 것을 막는다.
                          setAddrMode(v);
                          setPayData({
                            ...payData,
                            // 해외는 국가 미선택('')으로 두고 아래 국가 선택에서 고르게 한다.
                            country_code: v === 'KR' ? KOREA_CODE : '',
                            country_name: '',
                            addr: '', detail_addr: '', zonecode: '', city: '', state_region: '',
                          });
                        }}
                      >
                        <ToggleButton value="KR">{translate('국내배송')}</ToggleButton>
                        <ToggleButton value="OVERSEAS">{translate('해외배송')}</ToggleButton>
                      </ToggleButtonGroup>

                      {/* 대부분 주문자가 곧 받는 사람이다. 켜 두면 위에서 받은 값이 그대로 따라오고,
                          다른 사람에게 보낼 때만 끄고 직접 적는다. */}
                      <FormControlLabel
                        control={<Checkbox size="small" checked={sameAsBuyer}
                          onChange={(e) => setSameAsBuyer(e.target.checked)} />}
                        label={<Typography variant="body2">{translate('주문자와 동일')}</Typography>}
                      />
                      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                        <TextField fullWidth size="small" label={translate('받는 사람')} value={payData.receiver || ''}
                          disabled={sameAsBuyer}
                          inputProps={{ maxLength: 이름최대 }} onChange={(e) => setPayData({ ...payData, receiver: e.target.value })} />
                        <TextField fullWidth size="small" label={translate('연락처')} value={payData.addr_phone || ''}
                          disabled={sameAsBuyer}
                          inputMode="tel" placeholder={isKR ? '010-1234-5678' : '+81 90-1234-5678'}
                          // 해외 번호는 국가번호(+)와 공백이 들어간다 — 국내 형식으로 걸러내면 입력이 막힌다.
                          onChange={(e) => setPayData({ ...payData, addr_phone: isKR ? sanitizePhoneInput(e.target.value) : e.target.value })} />
                      </Stack>

                      {isKR ? (
                        <>
                          <Stack direction="row" spacing={1} alignItems="flex-start">
                            <TextField size="small" label={translate('우편번호')} value={payData.zonecode || ''} InputProps={{ readOnly: true }} sx={{ width: 140 }} />
                            <Button variant="outlined" sx={{ height: 40 }} onClick={() => setPostOpen(true)}>{translate('우편번호 검색')}</Button>
                          </Stack>
                          <TextField fullWidth size="small" label={translate('주소')} value={payData.addr || ''} InputProps={{ readOnly: true }} placeholder={translate('우편번호 검색으로 입력')} />
                        </>
                      ) : (
                        <>
                          {/* 해외는 우편번호 검색(다음 우편번호 서비스)이 국내 전용이라 쓸 수 없다 — 직접 입력받는다. */}
                          {/* 국가는 목록에서 고르지 않고 직접 입력받는다 — 목록(27개국)에 없는
                              나라로는 아예 주문할 수 없었다. country_code 는 VARCHAR(2) 라
                              이름을 못 담으므로 해외 표식(ZZ)만 두고 이름은 country_name 에 담는다. */}
                          <TextField
                            fullWidth size="small"
                            label={translate('국가')}
                            placeholder={translate('예: 일본 / Japan')}
                            value={payData.country_name || ''}
                            inputProps={{ maxLength: 60 }}
                            onChange={(e) => setPayData({
                              ...payData,
                              country_name: e.target.value,
                              country_code: String(e.target.value).trim() ? OVERSEAS_CODE : '',
                            })}
                          />
                          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                            <TextField fullWidth size="small" label={translate('도시')} value={payData.city || ''}
                              onChange={(e) => setPayData({ ...payData, city: e.target.value })} />
                            <TextField fullWidth size="small" label={translate('주/지역')} value={payData.state_region || ''}
                              onChange={(e) => setPayData({ ...payData, state_region: e.target.value })} />
                          </Stack>
                          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                            <TextField fullWidth size="small" label={translate('주소')} value={payData.addr || ''}
                              onChange={(e) => setPayData({ ...payData, addr: e.target.value })} />
                            <TextField size="small" label={translate('우편번호')} value={payData.zonecode || ''} sx={{ width: { xs: '100%', sm: 160 } }}
                              onChange={(e) => setPayData({ ...payData, zonecode: e.target.value })} />
                          </Stack>
                        </>
                      )}
                      <TextField fullWidth size="small" id="order-detail-addr" label={translate('상세주소')} value={payData.detail_addr || ''}
                        onChange={(e) => setPayData({ ...payData, detail_addr: e.target.value })} />
                      {/* 배송 요청사항 — 받을 자리가 아예 없어서 고객이 전화로 말하거나 포기했다.
                          주소록이 아니라 '이 주문' 에 남긴다(주소록 행은 나중에 고쳐지거나 지워진다). */}
                      <TextField fullWidth size="small" multiline minRows={2}
                        label={translate('배송 요청사항 (선택)')}
                        placeholder={translate('예) 부재 시 경비실에 맡겨 주세요')}
                        value={payData.delivery_memo || ''}
                        inputProps={{ maxLength: 200 }}
                        onChange={(e) => setPayData({ ...payData, delivery_memo: e.target.value })} />
                      {isMember && addressList.length > 0 && (
                        <Button size="small" variant="text" onClick={() => setDirectMode(false)} sx={{ alignSelf: 'flex-start' }}>{translate('← 주소록에서 선택')}</Button>
                      )}
                    </Stack>
                  )}
                </CardContent>
              </Card>

              {/* ※ 주문 추가 입력항목(행사일 등)은 여기가 아니라 **상품상세**에서 받는다.
                  값은 장바구니 줄(products[i].order_form_values)에 실려 그대로 백엔드로 간다.
                  주문서에서 한 번만 받던 때는 날짜가 다른 두 상품을 담으면 하나밖에 못 받았다. */}

              {/* 사용할 포인트 — 휴대폰 전용 자리(2026-09-11). PC 는 오른쪽 상자 안에 있다.
                  휴대폰에서는 오른쪽 상자를 숨기므로 이 칸을 결제수단 **위** 에 둔다 — 포인트를 쓰면 총 결제금액이
                  바뀌므로 결제수단을 고르기 전에 정해야 한다(예전엔 결제수단 목록보다 아래, 페이지 맨 끝이었다). */}
              {isMember && 포인트쓰는몰(themeDnsData) && !여러곳 && (
                <Card sx={{ mb: 3, display: { xs: 'block', md: 'none' } }}>
                  <CardHeader title={translate('사용할 포인트')} />
                  <CardContent>
                    <CheckoutPointField withLabel={false} themeDnsData={themeDnsData} payData={payData} setPayData={setPayData} total={orderTotals.amount} />
                  </CardContent>
                </Card>
              )}

              {/* 결제수단 (약관 동의 후 선택) */}
              <Card sx={{ mb: 3 }}>
                <CardHeader title={translate('결제수단')} />
                <CardContent>
                  <Box sx={{ mb: 2, pb: 1.5, borderBottom: '1px solid', borderColor: 'divider' }}>
                    <FormControlLabel
                      control={<Checkbox checked={agreeAll} onChange={(e) => toggleAgreeAll(e.target.checked)} />}
                      label={<Typography variant="subtitle2">{translate('주문 내용을 확인하였으며, 아래 약관에 모두 동의합니다.')}</Typography>}
                    />
                    <Divider sx={{ my: 1 }} />
                    <Stack sx={{ pl: 1 }}>
                      {/* 항목별 개별 동의 — '전체 동의'는 아래 두 개를 켜고 끄는 편의 장치일 뿐이고,
                          실제 결제 통과 조건은 두 항목이 각각 체크됐는지다. */}
                      <Stack direction="row" alignItems="center" justifyContent="space-between">
                        <FormControlLabel
                          control={<Checkbox size="small" checked={agree1} onChange={(e) => setAgree1(e.target.checked)} />}
                          label={<Typography variant="body2">{translate('이용약관 동의')}<Box component="span" sx={{ color: 'error.main' }}>{translate('(필수)')}</Box></Typography>}
                        />
                        <Button size="small" variant="text" sx={{ minHeight: 40, px: 1.5 }} onClick={() => setOpenPolicy(openPolicy === 1 ? 0 : 1)}>
                          {openPolicy === 1 ? translate("접기") : translate("보기")}
                        </Button>
                      </Stack>
                      {openPolicy === 1 && (
                        <Box sx={{ height: '12rem', overflowY: 'auto', border: '1px solid', borderColor: 'divider', borderRadius: 1, mb: 1 }}>
                          <Policy type={0} />
                        </Box>
                      )}
                      <Stack direction="row" alignItems="center" justifyContent="space-between">
                        <FormControlLabel
                          control={<Checkbox size="small" checked={agree2} onChange={(e) => setAgree2(e.target.checked)} />}
                          label={<Typography variant="body2">{translate('개인정보 수집 및 이용 동의')}<Box component="span" sx={{ color: 'error.main' }}>{translate('(필수)')}</Box></Typography>}
                        />
                        <Button size="small" variant="text" sx={{ minHeight: 40, px: 1.5 }} onClick={() => setOpenPolicy(openPolicy === 2 ? 0 : 2)}>
                          {openPolicy === 2 ? translate("접기") : translate("보기")}
                        </Button>
                      </Stack>
                      {openPolicy === 2 && (
                        <Box sx={{ height: '12rem', overflowY: 'auto', border: '1px solid', borderColor: 'divider', borderRadius: 1 }}>
                          <Policy type={1} />
                        </Box>
                      )}
                      {/* 취소·반품 안내 — 동의 항목이 아니라 '읽을 수 있게' 두는 것이다.
                          이용약관과 같은 방식으로 접었다 폈다 한다(가맹점 요청 2026-08-21).
                          본문은 손으로 적지 않고 scripts/policy/source/cancel.txt 에서 생성한 것을 쓴다. */}
                      <Stack direction="row" alignItems="center" justifyContent="space-between">
                        <Typography variant="body2">{translate('주문 취소 및 반품 안내')}</Typography>
                        <Button size="small" variant="text" sx={{ minHeight: 40, px: 1.5 }} onClick={() => setOpenPolicy(openPolicy === 3 ? 0 : 3)}>
                          {openPolicy === 3 ? translate("접기") : translate("보기")}
                        </Button>
                      </Stack>
                      {openPolicy === 3 && (
                        <Box sx={{ height: '12rem', overflowY: 'auto', border: '1px solid', borderColor: 'divider', borderRadius: 1, mt: 1 }}>
                          <Policy type={POLICY_TYPE.CANCEL} embedded />
                        </Box>
                      )}
                    </Stack>
                    {!agreeAll && (
                      <Typography variant="caption" sx={{ color: 'text.secondary', pl: 1, mt: 1, display: 'block' }}>{translate('필수 항목에 모두 동의하셔야 결제를 진행할 수 있습니다.')}</Typography>
                    )}
                  </Box>
                  <Stack spacing={1.5}>
                    {paymentModules.map((item, idx) => {
                      // 포스페이는 8개 옵션이 모두 type='auth_forspay'라, pay_method까지 봐야 클릭한 하나만 선택 표시됨
                      const selected = buyType == item?.type && (item?.type != 'auth_forspay' || buyPayMethod == item?.pay_method);
                      const fm = item?.pay_method ? _.find(forspayMethodList, { key: item.pay_method }) : null; // 결제수단 로고
                      return (
                        <Box key={idx}>
                          <Paper variant="outlined"
                            sx={{ p: 2, cursor: 'pointer', borderColor: selected ? 'primary.main' : 'divider', borderWidth: selected ? 2 : 1 }}
                            onClick={() => selectPayType(item)}>
                            <Stack direction="row" spacing={1.5} alignItems="center">
                              {fm?.icon && <Iconify icon={fm.icon} width={26} sx={{ color: fm.color, flexShrink: 0 }} />}
                              <Box>
                                <Typography variant="subtitle2">{translate(item.title)}</Typography>
                                {item.description && <Typography variant="body2" sx={{ color: 'text.secondary' }}>{translate(item.description)}</Typography>}
                              </Box>
                            </Stack>
                          </Paper>
                          {/* 고른 수단 바로 아래 — 총 결제금액과 다음 동작(결제수단패널 주석 참고) */}
                          {selected && 패널있는수단.includes(buyType) && 결제수단패널()}
                        </Box>
                      );
                    })}
                    {paymentModules.length == 0 && (
                      <Typography variant="body2" sx={{ color: 'text.secondary' }}>{translate('등록된 결제수단이 없습니다.')}</Typography>
                    )}
                  </Stack>

                </CardContent>
              </Card>

            </Grid>

            {/* ── 우: 결제 요약 ── PC 전용(2026-09-11 사장님 결정)
                장바구니와 같은 두 칸 — 오른쪽 상자에서 금액·포인트를 보고 결제한다(장바구니의 「주문하기」 자리).
                휴대폰에서는 이 칸이 결제수단 목록 아래로 떨어져 같은 금액을 세 번째로 보여 줄 뿐이라 숨긴다
                (휴대폰은 상품 아래 요약 + 고른 결제수단 아래 결제하기, 포인트는 결제수단 위). */}
            <Grid item xs={12} md={4} sx={{ display: { xs: 'none', md: 'block' } }}>
              {/* 헤더 밑에 붙여 따라온다 — top: 24 고정이던 때는 고정 헤더(162px) 밑에 상자 윗부분이 가려졌다 */}
              <StickyBelowHeader>
                <CheckoutSummary
                  enableDiscount
                  // 여러 곳으로 배송은 포인트를 함께 못 쓴다 — 입력칸을 숨긴다(서버도 거절한다)
                  enablePoint={!여러곳}
                  goods={요약.goods}
                  options={요약.options}
                  count={요약.count}
                  themeDnsData={themeDnsData}
                  payData={payData}
                  setPayData={setPayData}
                  total={orderTotals.amount}
                  shipping={orderTotals.delivery}
                  shipActive={orderTotals.shipActive}
                  discount={요약.discount}
                  // '총액'은 할인 전 상품가(배송비 제외)로 넘긴다 = merchTotal(할인가) + 할인액.
                  // (1) 화면에서 '총액 − 할인 + 배송비 − 포인트 = 총 결제금액' 이 맞아떨어진다.
                  //     merchTotal 만 넘기면 이미 할인이 반영된 값이라 할인 행을 또 빼는 셈이 돼 계산이 안 맞았다.
                  // (2) CheckoutSummary 의 포인트 입력 잠금 기준이 subtotal - discount 인데,
                  //     merchTotal 을 넘기면 할인이 이중 차감돼 기준금액이 실제보다 작게 나온다.
                  //     그래서 카트에선 포인트를 넣을 수 있는데 주문서에선 잠기는 불일치가 있었다. 같이 해소된다.
                  subtotal={요약.subtotal}
                  shippingNote={요약.배송비안내}
                  island={orderTotals.island}
                />
                {/* PC 결제 자리 — 포스페이·페이레터는 여기서 결제창을 연다. 수기결제처럼 입력란이 있는 수단은
                    결제수단 아래 입력란 안에 결제 버튼이 있으므로 여기서는 안내만 한다. */}
                {리다이렉트형 ? (
                  <Box sx={{ mt: 2 }}>{결제하기버튼()}</Box>
                ) : (
                  <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mt: 1, textAlign: 'center' }}>{translate('결제수단을 선택한 뒤 결제 방법(결제하기 버튼 또는 입력란)에 따라 진행하세요.')}</Typography>
                )}
              </StickyBelowHeader>
            </Grid>
          </Grid>
        )}
      </Wrappers>
    </>
  );
}
