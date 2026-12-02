import { isShopgoBrand } from 'src/utils/is-shopgo';

// 상품후기 규칙 — 프론트 쪽 사본.
//
// 백엔드(utils.js/review-policy.js)와 **같은 규칙**이어야 한다. 화면은 '보여 줄지·버튼을 둘지'를
// 이걸로 정하고, 서버는 같은 규칙으로 요청을 다시 판정한다. 두 벌이 어긋나면
// '버튼은 있는데 누르면 거절되는' 일이 나므로 검사(scripts/checks/review-policy.mjs)가 대조한다.
//
// 설계 문서: ShopGo 후기·별점 설계(2026-09-07, 결정 반영 09-14).

// shopgo 산하 몰의 is_use_review 가 비어 있을 때의 기본값. 백엔드 REVIEW_DEFAULT_ON_SHOPGO 와 같아야 한다.
// 2026-09-15 사장님 결정: 산하 몰도 기본 켜짐, 대신 가맹점이 「후기설정」에서 끌 수 있다. (배포 첫날만 꺼짐으로 확인했다)
export const REVIEW_DEFAULT_ON_SHOPGO = true;

// 비어 있으면(미설정) 기본값 d. ⚠ Number('') 은 0 이라 그냥 Number 로 읽으면 '미설정' 이 0 이 된다.
const 수 = (v, d) => {
  if (v === undefined || v === null || String(v).trim() === '') return d;
  const n = Number(String(v).replace(/,/g, ''));
  return Number.isFinite(n) ? n : d;
};
const 설정 = (dns) => {
  let s = dns?.setting_obj ?? {};
  if (typeof s === 'string') { try { s = JSON.parse(s); } catch (e) { s = {}; } }
  return s ?? {};
};

// 이 몰이 후기를 쓰는가. 예전엔 isShopgoBrand 로 산하 몰을 통째로 막았다(2026-08-07) —
// 이제는 가맹점이 「후기설정」 탭에서 켜고 끈다. 다른 배포 브랜드는 늘 켜져 있던 그대로.
export const isReviewEnabled = (dns) => {
  const raw = 설정(dns).is_use_review;
  if (raw === undefined || raw === null || raw === '') return isShopgoBrand(dns) ? REVIEW_DEFAULT_ON_SHOPGO : true;
  return Number(raw) === 1;
};

// 화면이 미리 알아야 하는 값(글자 수 안내·사진 허용·안내문). 서버가 최종 판정한다.
export const reviewSettings = (dns) => {
  const s = 설정(dns);
  return {
    enabled: isReviewEnabled(dns),
    allow_photo: (s.review_allow_photo === undefined || s.review_allow_photo === null || s.review_allow_photo === '') ? true : Number(s.review_allow_photo) === 1,
    // 비회원 구매자 후기(비회원 주문조회에서 본인 확인 후 작성). 백엔드 review-policy.js 와 같은 기본값(켜짐).
    allow_guest: (s.review_allow_guest === undefined || s.review_allow_guest === null || s.review_allow_guest === '') ? true : Number(s.review_allow_guest) === 1,
    // 「도움돼요」 버튼(+도움순 정렬). 백엔드 review-policy.js 와 같은 기본값(켜짐).
    use_helpful: (s.review_use_helpful === undefined || s.review_use_helpful === null || s.review_use_helpful === '') ? true : Number(s.review_use_helpful) === 1,
    min_length: Math.min(200, Math.max(1, Math.floor(수(s.review_min_length, 10)))),
    max_length: 1000,
    max_images: 5,
    window_days: Math.min(365, Math.max(7, Math.floor(수(s.review_window_days, 90)))),
    edit_days: Math.min(90, Math.max(0, Math.floor(수(s.review_edit_days, 7)))),
    best_max: Math.min(10, Math.max(0, Math.floor(수(s.review_best_max, 3)))),
    notice: String(s.review_notice ?? '').slice(0, 300),
    // 후기 쓸 수 있는 사람(2026-12-02). 백엔드 review-policy.js 와 같은 값·기본값.
    scope: REVIEW_SCOPES.includes(s.review_scope) ? s.review_scope : REVIEW_SCOPE_DEFAULT,
    best_criteria: String(s.review_best_criteria ?? '').slice(0, 500),
    hide_criteria: String(s.review_hide_criteria ?? '').slice(0, 500),
  };
};

// 후기 쓸 수 있는 사람. 지금은 receiver(구매한 손님+선물받은 분) 하나뿐이고 가맹점이 고르는 칸도 없다.
// 2026-12-02 사장님: 「구매한 손님만」·「누구나」를 빼고 하나로 통일. open(누구나) 화면·서버 코드는 남겨 두었다 —
// 필요한 가맹점이 생기면 여기와 백엔드 review-policy.js 의 목록에 'open' 을 되살리고 후기설정에 고르는 칸을 다시 둔다.
export const REVIEW_SCOPES = ['receiver'];
export const REVIEW_SCOPE_DEFAULT = 'receiver';
export const allowsRecipient = (settings) => settings?.scope === 'receiver' || settings?.scope === 'open';

// 관리자가 후기를 숨길 때 고르는 사유. 「후기 운영 안내」의 숨김 기준과 같은 목록이어야 한다
// (전자상거래법 제21조의4 — 밝힌 기준 밖의 이유로 숨기지 않도록).
export const REVIEW_HIDE_REASONS = [
  '욕설·비방',
  '개인정보 노출',
  '광고·홍보',
  '상품과 관계없는 내용',
  '같은 내용 반복',
  '법을 어기는 내용',
];

// 가맹점이 「BEST 후기 고르는 기준」을 비워 두면 운영 안내에 들어가는 문장. 후기설정 칸에도 흐리게 보여 준다.
export const REVIEW_BEST_DEFAULT = '사진이 있고 사용 경험이 구체적인 후기를 고르며, 별점 높낮이는 기준이 아닙니다.';

// 「후기 운영 안내」 내용 — 여섯 줄(2026-12-02 사장님: 법이 요구하는 것만 짧게). 손님 화면 창과 관리자 설정 미리보기가 같은 걸 쓴다.
// 근거: 전자상거래법 제21조의4·시행령 제27조의3(2026-07-21 시행) — 작성 권한, 게시 기간, 별점 기준과 효과,
//       숨김·삭제 기준, 이의 제기 방법(+ BEST 같은 선정 기준)을 후기 첫 화면(또는 연결 화면)에 밝힌다.
// 사용법 설명(어디서 쓰는지·수정 기간·한 줄 1건)은 「후기 쓰기」 창이 안내하므로 여기 넣지 않는다.
// 한 줄 = { label, parts }. part 는 [사전 키, 값] · { raw: 가맹점이 쓴 글 } · { list: 사전 키 목록 }(쉼표로 잇고 마침표).
export const reviewPolicySections = (settings, { csPhone = '' } = {}) => {
  const s = settings ?? {};
  const open = s.scope === 'open';
  const 줄 = [];
  줄.push({ label: '쓸 수 있는 분', parts: [
    ['이 몰에서 구매한 손님과 선물받은 분이 상품을 받은 뒤 {{n}}일 안에 쓸 수 있습니다.', { n: s.window_days }],
    ...(open ? [['로그인한 회원은 구매하지 않아도 쓸 수 있고, 구매·수령이 확인된 후기에는 「구매 확인」이 붙습니다.']] : []),
  ] });
  줄.push({ label: '게시 기간', parts: [['작성자가 지우거나 아래 기준으로 숨겨지기 전까지 게시됩니다.']] });
  줄.push({ label: '별점', parts: [
    open ? ['상품 평균 별점은 「구매 확인」 후기의 평균입니다.'] : ['상품 평균 별점은 보이는 후기의 평균입니다.'],
    ...(s.use_helpful ? [['「도움순」은 「도움돼요」가 많은 순서입니다.']] : []),
  ] });
  줄.push({ label: 'BEST', parts: s.best_max > 0
    ? [['판매자가 상품마다 최대 {{n}}개를 고릅니다.', { n: s.best_max }], s.best_criteria ? { raw: s.best_criteria } : [REVIEW_BEST_DEFAULT]]
    : [['이 몰은 BEST 후기를 따로 고르지 않습니다.']] });
  줄.push({ label: '숨김 기준', parts: [
    { list: REVIEW_HIDE_REASONS },
    ...(s.hide_criteria ? [{ raw: s.hide_criteria }] : []),
    ['주문이 전부 취소되면 자동으로 숨겨집니다.'],
    ['별점이 낮다는 이유로는 숨기지 않습니다.'],
  ] });
  줄.push({ label: '알림·이의 제기', parts: [
    ['숨기면 사유를 작성자에게 알려 드립니다.'],
    csPhone ? ['이의가 있으면 고객센터({{phone}})로 연락해 주세요.', { phone: csPhone }] : ['이의가 있으면 고객센터로 연락해 주세요.'],
  ] });
  return 줄;
};

// 남은 날짜(마감 표시용). 마감이 없거나 지났으면 null.
export const daysLeft = (deadline) => {
  if (!deadline) return null;
  const ms = new Date(deadline).getTime() - Date.now();
  if (!Number.isFinite(ms) || ms < 0) return null;
  return Math.ceil(ms / 86400000);
};

// 후기 한 건의 첫 사진. 새 열(images JSON)이 우선, 예전 한 장짜리(content_img·profile_img)도 살린다.
export const reviewImageOf = (item) => {
  let list = item?.images;
  if (typeof list === 'string') { try { list = JSON.parse(list); } catch (e) { list = []; } }
  if (Array.isArray(list) && list.length) return list[0];
  return item?.content_img || item?.profile_img || '';
};

// 상품 상세 주소. 쇼핑몰형(shop_demo_num>0)은 /shop/item, 블로그형은 /blog/product.
export const productPath = (dns, productId) =>
  Number(dns?.shop_demo_num) > 0 ? `/shop/item/${productId}` : `/blog/product/${productId}`;

// 날짜만(YYYY-MM-DD). 후기 목록은 시각까지 보여 줄 이유가 없다.
export const dateOnly = (v) => {
  if (!v) return '';
  const s = String(v);
  return s.length >= 10 ? s.slice(0, 10) : s;
};

// 프레임(계열)별 후기 옷. 안의 내용은 같고 놓이는 자리·톤만 다르다(설계 §7.5).
//   full    프레임1·2  — 탭/섹션, 큰 평균 + 분포 막대 + 사진 모아보기
//   compact 프레임3·4  — 접이식 한 줄, 좁은 폭용 목록(분포 막대 없음)
//   panel   프레임5    — 「REVIEWS N — 4.7」 한 줄, 옆에서 열리는 패널, 별 없이 숫자
//   pastel  프레임6    — 둥근 카드, 사진 캐러셀, 핑크 별
export const REVIEW_VARIANTS = ['full', 'compact', 'panel', 'pastel'];
