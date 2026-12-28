import axios from './axios';
import { serialize } from 'object-to-formdata';

// 링크결제(2026-12-23) — 주문서에서 「링크결제」를 고르면 결제창 대신 결제 링크를 받고, 기다리는 화면(/shop/auth/pay-link)으로 간다.
//
// 링크 주소와 화면 열쇠(token)는 주문을 만든 응답에 **한 번만** 온다. 포스페이도 다시 주지 않고 우리 서버도 저장하지 않는다.
// 그래서 이 탭(sessionStorage)에 둔다 — 새로고침해도 남고, 탭을 닫으면 사라진다. 사라져도 결제는 서버가 1분마다 확인해 반영한다.
// 주소창에는 주문번호만 싣는다. 링크를 아는 사람은 누구나 결제 화면을 열 수 있어 방문기록·서버 로그에 남기지 않는다.

const 열쇠 = 'payLink';

export const 링크저장 = (값) => {
    try { sessionStorage.setItem(열쇠, JSON.stringify(값)); } catch (e) { /* noop */ }
};
export const 링크읽기 = (ord_num) => {
    try {
        const 것 = JSON.parse(sessionStorage.getItem(열쇠) || 'null');
        return 것?.token && ord_num && String(것.ord_num) === String(ord_num) ? 것 : null;
    } catch (e) { return null; }
};
export const 링크지우기 = () => {
    try { sessionStorage.removeItem(열쇠); } catch (e) { /* noop */ }
};

export const 링크화면주소 = (ord_num) => `/shop/auth/pay-link?ord_num=${encodeURIComponent(String(ord_num))}`;

// ── 문자(2026-12-23) ──
// 링크는 주문을 만들 때·새 링크를 받을 때 서버가 문자로 보낸다. 화면은 결과를 보여 주고, 다시 보내 달라고 할 때 주소와 서명(sig)을 돌려준다.
//   문자: { 번호, 결과 } — 결과는 서버 link-sms.js 의 값(sent·failed·unknown·limited·too_soon·bad_phone). 번호를 비우고 주문했으면 둘 다 ''.
//   서명이 안 왔으면 문자를 쓸 수 없는 때다(문자: null) — QR·링크 복사만 보인다.
export const 문자번호인가 = (v) => /^(010[0-9]{8}|01[16789][0-9]{7,8})$/.test(String(v ?? '').replace(/[^0-9]/g, '')); // 서버(order-alert.js 휴대폰인가)와 같은 규칙
export const 번호가림 = (v) => { const d = String(v ?? '').replace(/[^0-9]/g, ''); return `${d.slice(0, 3)}-****-${d.slice(-4)}`; };

// 주문 만들기 응답을 이 탭에 두고 기다리는 화면으로 간다.
export const 링크화면으로 = (res, { amount, item_name, link_phone } = {}) => {
    링크저장({
        ord_num: res.pay_ord, url: res.link_url, token: res.link_token, 번째: res.link_issue,
        끝: Date.now() + (Number(res.link_remain_sec) || 0) * 1000, amount, item_name,
        sig: res.link_sig, 문자: res.link_sig ? { 번호: link_phone || '', 결과: res.link_sms || '' } : null,
    });
    window.location.href = 링크화면주소(res.pay_ord);
};

// 기다리는 화면이 서버에 묻는다. apiManager 를 쓰지 않는다 — 몇 초마다 묻는데 한 번 끊길 때마다 알림이 뜬다.
//   무엇: status · reissue · close · sms(더: url·sig·phone)       반환: { ok: true, data } · { ok: false, message }
export const 링크요청 = async (무엇, { ord_num, token }, 더 = {}) => {
    try {
        const { data: r } = await axios.post(`/api/pays/forspay/link/${무엇}`, serialize({ ord_num, token, ...더 }), { timeout: 40000 });
        return r?.result > 0 ? { ok: true, data: r.data } : { ok: false, message: r?.message };
    } catch (err) {
        // 거절도 여기로 온다(서버가 실패를 HTTP 500 으로 준다). 서버 문구가 없으면 통신이 끊긴 것이다.
        return { ok: false, message: Number(err?.result) < 0 ? err?.message : '' };
    }
};
