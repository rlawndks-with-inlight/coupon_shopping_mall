// 결제 링크(관리자 「주문관리 › 결제 링크 보내기」, 2026-12-28) — 손님 화면에는 없는 기능이다.

// 쓸 수 있는 몰인가. 본사가 결제모듈에서 「링크결제」를 켠 몰에만 서버가 pay_link 를 준다(포스페이의 결제 링크 권한 키가 있어야 켤 수 있다).
// 메뉴와 화면, 새 주문 알림 안내가 같이 쓴다.
export const 링크결제몰인가 = (dns) => !!dns?.pay_link;
// 링크를 손님 휴대폰·메일로 보낼 수 있는 몰인가 — 보내는 방법 고르기와, 개인정보처리방침의 발송업체 안내가 본다.
export const 링크문자몰인가 = (dns) => !!dns?.pay_link?.sms;
export const 링크메일몰인가 = (dns) => !!dns?.pay_link?.mail;

export const 문자번호인가 = (v) => /^(010[0-9]{8}|01[16789][0-9]{7,8})$/.test(String(v ?? '').replace(/[^0-9]/g, '')); // 서버(order-alert.js 휴대폰인가)와 같은 규칙
export const 메일주소인가 = (v) => String(v ?? '').length <= 100 && /^[A-Za-z0-9._%+-]{1,64}@(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}$/.test(String(v ?? '')); // 서버(link-mail.js)와 같은 규칙
