import { FRONT_ROOT, BACK_ROOT, 백엔드있음, 주석제거 } from './_roots.mjs';
import { readFileSync, existsSync } from 'fs';

// 상품후기 규칙이 화면과 서버에서 같은지, 그리고 2026-08-07 에 감췄던 이유가 되살아나지 않는지 본다.
//
// [왜 필요한가]
//   후기는 2026-09-14 에 다시 켰다(설계: ShopGo 후기·별점 설계). 감춘 이유는 '구매 확인 없음 ·
//   설정 스위치 없음 · 누구나 작성' 이었고, 이제 규칙이 프론트(src/utils/review.js)와
//   백엔드(utils.js/review-policy.js) 두 벌로 산다. 두 벌이 어긋나면 '버튼은 있는데 누르면 거절되는'
//   일이 나고, 켜고 끄기 판정이 한 곳이라도 옛 isShopgoBrand 로 남아 있으면 정책이 반쪽이 된다.
//   별점은 정수 1~5 — 예전엔 폼이 ×2 로 보내고 서버가 1~5 만 받아 3점 이상이 거절됐다.

let pass = 0, fail = 0;
const t = (name, cond, 곁들임) => {
    if (cond) { pass++; console.log('  ok  ' + name); }
    else { fail++; console.log('  FAIL ' + name + (곁들임 ? '\n        ' + 곁들임 : '')); }
};
const 읽기 = (p) => readFileSync(FRONT_ROOT + p, 'utf8');

// ── 두 벌의 기본값이 같다 ──────────────────────────────────────────────────
const front = 읽기('src/utils/review.js');
const 기본값 = (src) => src.match(/REVIEW_DEFAULT_ON_SHOPGO = (true|false)/)?.[1];
t('프론트 규칙 파일이 있다', /export const isReviewEnabled/.test(front));
if (백엔드있음) {
    const back = readFileSync(BACK_ROOT + 'utils.js/review-policy.js', 'utf8');
    t('shopgo 산하 기본값이 프론트·백엔드에서 같다', 기본값(front) !== undefined && 기본값(front) === 기본값(back),
        `프론트 ${기본값(front)} / 백엔드 ${기본값(back)} — 한쪽만 바꾸면 화면엔 있는데 서버가 거절한다`);
    // 같은 상한·하한(창·수정·글자 수)
    for (const [이름, 정규식] of [['최소 글자', /review_min_length, 10\)/], ['작성 기간', /review_window_days, 90\)/], ['수정 기간', /review_edit_days, 7\)/], ['BEST 개수', /review_best_max, 3\)/]]) {
        t(`${이름} 기본값이 두 벌에서 같다`, 정규식.test(front) && 정규식.test(back));
    }
    // ── 서버가 다시 판정하는 것 ─────────────────────────────────────────
    const ctrl = 주석제거(readFileSync(BACK_ROOT + 'controllers/product_review.controller.js', 'utf8'));
    t('서버가 별점을 정수 1~5 로만 받는다', /\^\\d\+\$/.test(ctrl) && /n < 1 \|\| n > 5/.test(ctrl));
    t('서버가 주문 줄(order_id)로 구매를 확인한다', /reviewState\(\{ brand, userId, line, trx: line, existing \}\)/.test(ctrl),
        '구매 판정 없이 저장하면 2026-08-07 에 감췄던 이유로 되돌아간다');
    t('작성은 로그인한 본인 이름으로만(body 의 user_id 를 안 쓴다)', /user_id: userId/.test(ctrl) && !/user_id: req\.body/.test(ctrl));
    t('손님 목록은 숨긴 후기를 뺀다', /is_hidden=0/.test(ctrl));
    t('손님 목록의 작성자는 마스킹된다(회원 maskWriter · 비회원 가린 이름)', /writer: Number\(row\.user_id\) > 0 \? maskWriter\(/.test(ctrl));
    t('관리자 답글·숨김·BEST 는 레벨 10 이상', (ctrl.match(/checkLevel\(req\.cookies\.token, 10, res\)/g) || []).length >= 4);
    // 주석에도 '/:id' 가 적혀 있다(왜 앞에 두는지 설명) — 코드만 본다.
    const route = 주석제거(readFileSync(BACK_ROOT + 'routes/product_review.route.js', 'utf8'));
    t("고정 경로(summary·writable·manage)가 '/:id' 보다 앞이다",
        route.indexOf("'/summary'") < route.indexOf("'/:id'") && route.indexOf("'/writable'") < route.indexOf("'/:id'") && route.indexOf("'/manage'") < route.indexOf("'/:id'"),
        "뒤에 두면 :id 가 'summary' 를 먹는다");
    const cancel = 주석제거(readFileSync(BACK_ROOT + 'utils.js/cancel.js', 'utf8'));
    t('취소 두 경로(전체·줄 단위) 모두 후기를 숨긴다', (cancel.match(/hideReviewsForCanceled\(tid\)/g) || []).length >= 2,
        '설계 §4.6 — 전액 취소·반품이면 숨김, 일부면 유지');
    const agg = 주석제거(readFileSync(BACK_ROOT + 'controllers/product.controller.js', 'utf8'));
    t('평균 별점은 /2 없이 1~5 눈금으로 센다', /ROUND\(AVG\(scope\), 1\)/.test(agg) && !/AVG\(scope\)\/2/.test(agg));
    t('마이그레이션 파일이 있다(컬럼 ①·별점 눈금 ②)', existsSync(BACK_ROOT + 'migrations/2026-09-14_product_reviews_v2.sql') && existsSync(BACK_ROOT + 'migrations/2026-09-14_product_reviews_scope.sql'),
        '별점 눈금 변환은 집계 코드 배포와 같은 자리에서 돌려야 해서 파일을 나눴다');
} else {
    console.log('  --  백엔드 폴더가 없어 서버 쪽 검사는 건너뜀');
}

// ── 화면: 켜고 끄기 판정이 한 곳도 옛 방식으로 남지 않았다 ──────────────────
const 후기화면 = [
    'src/views/@dashboard/e-commerce/details/ProductDetailsReview.js',
    'src/views/@dashboard/e-commerce/details/ProductDetailsSummary.js',
    'src/views/section/shop/HomeProductReview.js',
    'src/views/section/blog/HomeProductReview.js',
    'src/views/blog/product/id/demo-2.js',
    ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `src/views/shop/demo-${n}/item/[id].js`),
];
for (const p of 후기화면) {
    const src = 주석제거(읽기(p));
    t(`${p.replace('src/views/', '')}: 후기 판정이 isReviewEnabled 다`, /isReviewEnabled\(/.test(src) && !/isShopgoBrand\(themeDnsData\)/.test(src),
        'isShopgoBrand 로 막으면 가맹점이 후기설정에서 켜도 안 보인다');
}

// ── 화면: 여섯 프레임 전부 같은 컴포넌트를 쓴다 ─────────────────────────────
for (const [p, variant] of [['src/views/shop/demo-1/item/[id].js', 'full'], ['src/views/shop/demo-2/item/[id].js', 'full'],
    ['src/views/blog/product/id/demo-1.js', 'compact'], ['src/views/blog/product/id/demo-2.js', 'compact'],
    ['src/views/blog/product/id/demo-4.js', 'panel'], ['src/views/blog/product/id/demo-9.js', 'pastel']]) {
    t(`${p.replace('src/views/', '')}: 후기 컴포넌트(variant=${variant})`, new RegExp(`<ProductDetailsReview product=\\{[^}]+\\} variant="${variant}"`).test(읽기(p)));
}

// ── 화면: 별점은 정수, 제목 없음, 사진은 우리 업로더 ───────────────────────
const dialog = 주석제거(읽기('src/components/elements/shop/review/ReviewWriteDialog.js'));
t('작성 창의 별점은 정수(precision=1)이고 ×2 하지 않는다', /precision=\{1\}/.test(dialog) && !/\* 2/.test(dialog) && !/\/ 2/.test(dialog));
// 'subtitle2' 같은 MUI 변형 이름에 걸리지 않게 낱말 경계로 본다.
t('작성 창에 제목 칸이 없다', !/\btitle\b/.test(dialog.replace(/DialogTitle/g, '')));
t('사진은 Cloudinary 업로더(uploadFilesByManager)로 올린다', /uploadFilesByManager\(/.test(dialog) && !/upload\/single/.test(dialog));
t('사진은 최대 5장', /max_images/.test(dialog));

// ── 주문내역: 줄마다 후기 버튼 ────────────────────────────────────────────
for (const p of ['src/components/elements/shop/common.js', 'src/views/blog/auth/my-page/order/demo-1.js', 'src/views/blog/auth/my-page/order/demo-2.js', 'src/views/blog/auth/my-page/order/demo-4.js']) {
    const src = 읽기(p);
    t(`${p.replace('src/', '')}: 주문 줄에 「후기 쓰기」 버튼`, /<ReviewWriteButton line=\{reviewLines\[/.test(src) && /useReviewWritable\(\)/.test(src));
}

// ── 관리자: 메뉴·설정 탭 ──────────────────────────────────────────────────
const nav = 읽기('src/layouts/manager/nav/config-navigation.js');
t('상품관리 아래 「후기관리」 메뉴', /title: '후기관리', path: PATH_MANAGER\.products\.reviews/.test(nav));
t('후기관리 화면이 있다', existsSync(FRONT_ROOT + 'src/pages/manager/products/reviews.js'));
const 설정 = 읽기('src/pages/manager/settings/default/[brand_id].js');
t('기본설정에 「후기설정」 탭(레벨 40)', /label: '후기설정'/.test(설정) && /currentTab == 9 &&/.test(설정));
t('후기설정 탭이 is_use_review 를 저장한다', /\['is_use_review'\]: e\.target\.checked \? 1 : 0/.test(설정));

// ── 「도움돼요」(2026-09-14, 선택 기능) ────────────────────────────────
t('후기설정 탭이 review_use_helpful 을 저장한다', /\['review_use_helpful'\]: e\.target\.checked \? 1 : 0/.test(설정));
t('프론트가 use_helpful 을 읽는다', /use_helpful:/.test(front));
if (백엔드있음) {
    const back2 = readFileSync(BACK_ROOT + 'utils.js/review-policy.js', 'utf8');
    const ctrl2 = 주석제거(readFileSync(BACK_ROOT + 'controllers/product_review.controller.js', 'utf8'));
    const route2 = 주석제거(readFileSync(BACK_ROOT + 'routes/product_review.route.js', 'utf8'));
    t('백엔드도 use_helpful 을 같은 기본값(켜짐)으로 읽는다', /review_use_helpful === ''\) \? true/.test(back2) && /review_use_helpful === ''\) \? true/.test(front));
    t('도움돼요는 회원만·관리자 제외·내 후기 제외', /helpful: async/.test(ctrl2) && /내 후기에는 누를 수 없습니다/.test(ctrl2) && /관리자 계정으로는 누를 수 없습니다/.test(ctrl2));
    t('도움돼요 건수는 실제로 바뀐 때만 ±1', /ins\.affectedRows > 0/.test(ctrl2) && /del\.affectedRows > 0/.test(ctrl2));
    t('도움돼요 경로가 /:id 앞에 있다', route2.indexOf("'/:id/helpful'") > -1 && route2.indexOf("'/:id/helpful'") < route2.indexOf("'/:id'"));
    t('도움돼요 표 마이그레이션 ③ 이 있다', existsSync(BACK_ROOT + 'migrations/2026-09-14_product_review_votes.sql'));
}

// ── 비회원 구매자 후기(2026-10-29) ─────────────────────────────────────
t('후기설정 탭이 review_allow_guest 를 저장한다', /\['review_allow_guest'\]: e\.target\.checked \? 1 : 0/.test(설정));
t('프론트가 allow_guest 를 같은 기본값(켜짐)으로 읽는다', /review_allow_guest === ''\) \? true/.test(front));
{
    const oc = 읽기('src/pages/shop/auth/order-check.js');
    t('비회원 주문조회가 후기 판정을 몸통(POST)으로 부른다', /apiManager\('product-reviews\/guest\/writable', 'create'/.test(oc));
    t('비회원 주문조회의 주문 줄마다 후기 버튼(guest 전달)', /<ReviewWriteButton line=\{reviewLines\[o\.id\]\} guest=\{guest\}/.test(oc));
    const dlg = 읽기('src/components/elements/shop/review/ReviewWriteDialog.js');
    t('작성창이 비회원이면 guest 경로로 보낸다', /guest \? 'product-reviews\/guest' : 'product-reviews'/.test(dlg));
}
if (백엔드있음) {
    const back3 = readFileSync(BACK_ROOT + 'utils.js/review-policy.js', 'utf8');
    const ctrl3 = 주석제거(readFileSync(BACK_ROOT + 'controllers/product_review.controller.js', 'utf8'));
    const route3 = 주석제거(readFileSync(BACK_ROOT + 'routes/product_review.route.js', 'utf8'));
    const idx3 = readFileSync(BACK_ROOT + 'index.js', 'utf8');
    t('백엔드도 allow_guest 기본 켜짐', /review_allow_guest === ''\) \? true/.test(back3));
    t('비회원·받은 분 판정은 그 플래그일 때만 소유 검사를 건너뛴다', /if \(!guest && !recipient && \(!\(Number\(userId\) > 0\)/.test(back3));
    t('비회원은 회원 주문에 못 쓴다', /if \(Number\(trx\?\.user_id\) > 0\) return \{ ok: false, state: 'not_owner'/.test(back3));
    t('비회원 본인 확인 = 전화번호+주문비밀번호+이 몰+비회원 주문', /guestTrxIds/.test(ctrl3) && /orderPasswordCandidates\(password\)/.test(ctrl3) && /\(user_id IS NULL OR user_id<=0\)/.test(ctrl3));
    t('비회원 작성·수정·삭제가 모두 주문 확인을 거친다', (ctrl3.match(/guestTrxIds\(brandId, guestCred\(req\)\)/g) || []).length >= 3);
    t('비회원 작성자는 가린 이름(guest_name)', /guest_name: guestName/.test(ctrl3) && /row\.guest_name \|\| '구매자'/.test(ctrl3));
    t('비회원 경로가 /:id 앞에 있다', route3.indexOf("'/guest/writable'") > -1 && route3.indexOf("'/guest/:id'") < route3.indexOf("'/:id'"));
    t('비회원 후기 경로에 횟수 제한', /app\.use\('\/api\/product-reviews\/guest', guestReviewLimiter\)/.test(idx3));
    t('비회원 후기 마이그레이션 ④ 가 있다', existsSync(BACK_ROOT + 'migrations/2026-10-29_product_reviews_guest.sql'));
}

// ── 후기 쓸 수 있는 사람·선물받은 분 후기·나중 구매 확인·운영 안내(2026-12-02) ─────────────
// [왜] 후기 쓸 수 있는 사람은 「구매자+선물받은 분」 하나다(2026-12-02 사장님: 「구매자만」·「누구나」를 빼고 통일 —
//      누구나(open) 코드는 남겨 두었고 목록에 없어 쓰이지 않는다). 두 벌의 기본값이 어긋나면 「후기 쓰기」 창에 「선물받은 분」이
//      있는데 서버가 거절한다. ③의 확인 안 된 후기가 별점 평균·BEST 에 섞이면 결정(평균은 구매 확인만)이 깨진다.
//      전자상거래법 제21조의4(2026-10-22 본격 적용) — 후기 운영 안내를 후기 화면에서 열 수 있어야 하고, 숨김 사유를 작성자에게 보여야 한다.
{
    const 기본범위 = (src) => src.match(/REVIEW_SCOPE_DEFAULT = '(\w+)'/)?.[1];
    const 범위목록 = (src) => src.match(/REVIEW_SCOPES = \[([^\]]+)\]/)?.[1]?.replace(/\s/g, '');
    t('프론트 기본 범위는 receiver(구매자+받은 분)', 기본범위(front) === 'receiver');
    t('프론트가 review_scope 를 읽는다', /review_scope/.test(front));
    // 2026-12-02 사장님: 법이 요구하는 것만 여섯 줄로(작성 권한·게시 기간·별점·BEST 기준·숨김 기준·알림과 이의 제기)
    t('후기 운영 안내가 여섯 줄(쓸 수 있는 분·게시 기간·별점·BEST·숨김 기준·알림·이의 제기)', ['쓸 수 있는 분', '게시 기간', '별점', 'BEST', '숨김 기준', '알림·이의 제기'].every((x) => front.includes(`label: '${x}'`)));
    t('운영 안내에 「별점이 낮다는 이유로 숨기지 않는다」', /별점이 낮다는 이유로는 숨기지 않습니다/.test(front));
    const pd = 주석제거(읽기('src/views/@dashboard/e-commerce/details/ProductDetailsReview.js'));
    t('후기 영역에서 「후기 운영 안내」를 연다', /<ReviewPolicyDialog /.test(pd) && /setPolicyOpen\(true\)/.test(pd));
    // 2026-12-02 「후기 쓰기」 하나로 합침: 비로그인·쓸 주문 없음이면 페이지 이동 없이 「후기 쓰기」 창(회원·비회원·선물받은 분)
    const 시작 = 주석제거(읽기('src/components/elements/shop/review/ReviewStartDialog.js'));
    t('후기 쓰기는 하나, 비로그인이면 창을 연다(페이지 이동 없음)', /<ReviewStartDialog /.test(pd) && /setStart\(\{ open: true, tab: 'member'/.test(pd) && !/router\.push\('\/shop\/auth\/order-check'\)/.test(pd));
    t('창의 「선물받은 분」은 ②·③ 몰에서만, 「비회원」은 비회원 후기 허용 몰에서만', /if \(allowsRecipient\(settings\)\) tabs\.push\(\['recipient'/.test(시작) && /if \(settings\.allow_guest\) tabs\.push\(\['guest'/.test(시작));
    t('창 안에서 로그인한다(login 호출)', /await login\(/.test(시작));
    t('별점은 평균에 들어간 후기가 있을 때만 그린다(rated)', /rated > 0 && <Rating/.test(pd));
    t('숨긴 내 후기에 사유·이의 제기 안내(my_hidden)', /list\?\.my_hidden/.test(pd));
    const notice = 읽기('src/components/elements/shop/review/ReviewHiddenNotice.js');
    t('숨김 안내에 고객센터 번호', /고객센터번호표시/.test(notice));
    const 관리 = 주석제거(읽기('src/pages/manager/products/reviews.js'));
    t('관리자 숨김 사유는 공개한 기준 목록에서만(자유 입력 없음)', /REVIEW_HIDE_REASONS/.test(관리) && !/'기타'/.test(관리));
    t('후기 쓸 수 있는 사람은 하나뿐 — 고르는 칸이 없고 목록은 receiver 만', !/\['review_scope'\]/.test(설정) && 범위목록(front) === "'receiver'");
    // 2026-12-02: 가맹점은 후기를 지우지 못하고 숨기기만, 숨길 때 작성자 연락처·문구
    t('후기관리에 삭제 단추가 없다(숨기기만)', !/'product-reviews', 'delete'/.test(관리));
    t('숨기기 창이 작성자 연락처를 한 건씩 받아 문구와 함께 보인다', /product-reviews\/\$\{row\.id\}\/contact/.test(관리) && /알림문구\(/.test(관리));
    const 사전 = 읽기('src/locales/langs/en.js');
    t('영어 사전에 운영 안내 문구', /"후기 운영 안내":/.test(사전) && /"비회원":/.test(사전) && /"선물받은 분":/.test(사전));
    if (백엔드있음) {
        const back4 = readFileSync(BACK_ROOT + 'utils.js/review-policy.js', 'utf8');
        const ctrl4 = 주석제거(readFileSync(BACK_ROOT + 'controllers/product_review.controller.js', 'utf8'));
        const route4 = 주석제거(readFileSync(BACK_ROOT + 'routes/product_review.route.js', 'utf8'));
        const idx4 = readFileSync(BACK_ROOT + 'index.js', 'utf8');
        t('백엔드 기본 범위도 receiver', 기본범위(back4) === 'receiver');
        t('범위 목록이 두 벌에서 같다', 범위목록(front) && 범위목록(front) === 범위목록(back4));
        t('받은 분 확인 = 이 몰 + 송장번호 + 받은 분 휴대폰(복호화 비교)', /invoice_num/.test(ctrl4) && /decPii\(r\.receiver_phone\)/.test(ctrl4));
        t('받은 분 작성·수정·삭제가 모두 송장 확인을 거친다', (ctrl4.match(/recipientTrxIds\(brandId, recipientCred\(req\)\)/g) || []).length >= 3);
        t('비회원 주문자는 받은 분 후기를 고치지 못한다', /row\.write_via === 'recipient'\) return \{ error: '리뷰를 찾을 수 없습니다\.' \}/.test(ctrl4));
        t('요약·상품 평균은 확인 안 된 후기를 뺀다', /ratedExtraSql\(table_name, sc\)/.test(ctrl4)
            && /ratedExtraSql\('product_reviews'/.test(readFileSync(BACK_ROOT + 'controllers/product.controller.js', 'utf8')));
        // 2026-12-02 실저장 시험에서 잡음: write_via='open' 은 예전 후기(NULL)에서 NULL → NOT(...) 이 예전 후기를 통째로 뺐다.
        t('확인 안 된 후기 조건은 NULL 안전 비교(<=>) — 예전 후기(write_via NULL)가 빠지지 않게', /write_via <=> 'open'/.test(back4) && !/write_via='open' AND \$\{alias\}\.order_id IS NULL/.test(back4)
            && /write_via <=> 'open' AND product_reviews\.order_id IS NULL/.test(readFileSync(BACK_ROOT + 'controllers/shop.controller.js', 'utf8')));
        t('③이 아닌 몰은 확인 안 된 후기를 목록에서 뺀다', /visibleExtraSql\(settings, table_name/.test(ctrl4) && /settings\?\.scope !== 'open'/.test(back4));
        t('확인 안 된 후기는 BEST 불가', /구매 확인된 후기만 BEST로 지정할 수 있습니다/.test(ctrl4));
        t('가맹점 관리자(10~49)는 후기를 못 지운다(숨기기로 안내)', /loginLevel >= 10 && loginLevel < 50/.test(ctrl4) && /후기는 삭제 대신 숨기기/.test(ctrl4));
        t('작성자 연락처는 관리자(레벨 10)·같은 브랜드만', /contact: async/.test(ctrl4) && route4.indexOf("'/:id/contact'") > -1 && route4.indexOf("'/:id/contact'") < route4.indexOf("'/:id'"));
        t('누구나 쓰기는 ③ 몰·로그인 회원만, 1인 1상품', /settings\.scope !== 'open'/.test(ctrl4) && /이미 이 상품에 후기를 쓰셨습니다/.test(ctrl4));
        t('숨길 때 시각(hidden_at)을 남긴다', /hidden_at=IF\(\?=1, NOW\(\), NULL\)/.test(ctrl4));
        t('받은 분·구매 확인 경로가 /:id 앞, 횟수 제한', route4.indexOf("'/recipient/:id'") > -1 && route4.indexOf("'/recipient/:id'") < route4.indexOf("'/:id'")
            && /product-reviews\/recipient', guestReviewLimiter/.test(idx4) && /:id\/verify', guestReviewLimiter/.test(idx4));
        t('마이그레이션 ⑤ 가 있다', existsSync(BACK_ROOT + 'migrations/2026-12-02_product_reviews_scope.sql'));
    }
}

console.log(`\n통과 ${pass} / 실패 ${fail}`);
process.exit(fail ? 1 : 0);
