import fs from 'fs';
import { BACK_ROOT, FRONT_ROOT, 주석제거 } from './_roots.mjs';

// 가맹점별 매출(2026-12-28) — 최상위 관리자(레벨50)만 보는 화면. 시험 결제·삭제 주문을 뺀 실제 매출이다.
// 본사 계정(forspay, 레벨40)이 보던 「가맹점 현황」·대시보드는 바꾸지 않는다(사장님 결정).
let pass = 0, fail = 0;
const t = (name, cond, 보기 = '') => { if (cond) { pass++; console.log('  ok  ' + name); } else { fail++; console.log('  FAIL ' + name + (보기 ? '\n       ' + 보기 : '')); } };
const 읽기 = (p) => 주석제거(fs.readFileSync(p, 'utf8'));

// ── 서버: 누가 볼 수 있나
const 컨트롤러 = 읽기(BACK_ROOT + 'controllers/merchant_application.controller.js');
const 본문 = (이름) => { const i = 컨트롤러.indexOf(`    ${이름}: async`); const j = 컨트롤러.indexOf('\n    },\n', i); return i >= 0 ? 컨트롤러.slice(i, j) : ''; };
const 매출 = 본문('sales'), 목록 = 본문('merchants'), 상세 = 본문('merchantDetail');
t('매출: 레벨50 확인이 조회보다 먼저', /requireMasterManager\(req, res, 50\)/.test(매출) && 매출.indexOf('requireMasterManager') < 매출.indexOf('가맹점매출('));
t('매출: 통과 못 하면 바로 끝낸다', /if \(!auth\) return;/.test(매출));
for (const [이름, 글] of [['현황 목록', 목록], ['현황 상세', 상세]]) {
    t(`${이름}: 본사 계정에도 금액이 그대로 나온다`, /total_sales: (merchants\.reduce|Number\()/.test(글) && !/requireMasterManager\(req, res, 50\)/.test(글));
}

const 길 = 읽기(BACK_ROOT + 'routes/merchant_application.route.js');
const 매출길 = 길.indexOf("route('/sales')"), 번호길 = 길.search(/route\('\/:id'\)/);
t("주소: '/sales' 가 '/:id' 보다 앞", 매출길 > 0 && (번호길 < 0 || 매출길 < 번호길));

// ── 서버: 무엇을 매출로 세나
const 계산 = 읽기(BACK_ROOT + 'utils.js/merchant-sales.js');
t('계산: 삭제한 주문·취소 원장 줄은 뺀다', /is_delete=0 AND \$\{t\}\.is_cancel=0/.test(계산));
t('계산: 결제완료 이후만', /trx_status>=5/.test(계산));
t('계산: 전체취소를 뺀다', /is_cancel_trans=1, t\.amount/.test(계산));
t('계산: 부분취소로 돌려준 현금을 뺀다', /부분환불합\(/.test(계산));
t('계산: 운영용 키가 있는 몰만', /\^fp_live_/.test(계산) && /!운영 \|\| 수\(r\.early\) === 1/.test(계산));
t('계산: 포스몰은 2026-10-20 부터', /99: '2026-10-20'/.test(계산));
t('계산: 키 값을 내보내지 않는다', !/pay_key[^\n]*(merchants|결과)/.test(계산) && !/logger|console/.test(계산));

// ── 화면
const 메뉴 = 읽기(FRONT_ROOT + 'src/layouts/manager/nav/config-navigation.js');
t('메뉴: 최상위만', /\.\.\.\(isDeveloper\(\) \? \[\{ title: '가맹점 매출', path: '\/manager\/merchant-sales' \}\] : \[\]\)/.test(메뉴));
const 화면 = 읽기(FRONT_ROOT + 'src/pages/manager/merchant-sales/index.js');
t('화면: 레벨50 아래에는 안내만', /최상위 = Number\(user\?\.level\) >= 50/.test(화면) && /최상위 관리자만 볼 수 있는 화면입니다/.test(화면));
t('화면: 무엇을 뺐는지 보여 준다', /매출에 넣지 않은 결제/.test(화면) && /excluded/.test(화면));
for (const [이름, 길이름] of [['가맹점 현황', 'src/pages/manager/merchants/index.js'], ['본사 대시보드', 'src/views/manager/dashboards/master.js']]) {
    t(`${이름}: 본사 계정에도 매출 카드가 있다`, /label="기간 매출[^>]*total_sales/.test(읽기(FRONT_ROOT + 길이름)));
}

console.log(`\n통과 ${pass} / 실패 ${fail}`);
if (fail) process.exit(1);
