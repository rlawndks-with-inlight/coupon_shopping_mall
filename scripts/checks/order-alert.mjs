import fs from 'fs';
import { BACK_ROOT, FRONT_ROOT, 주석제거 } from './_roots.mjs';

// 가맹점 새 주문 알림(2026-12-11, 문자로 정함 2026-12-28) — 지켜야 할 것을 붙잡아 둔다.
//   ① 결제가 확정되는 곳마다 알림을 부른다(빠지면 그 결제수단만 조용히 알림이 안 간다).
//   ② 같은 결제에 두 번 보내지 않는다 — 기록 테이블 UNIQUE + INSERT IGNORE.
//   ③ 알림이 결제를 막지 않는다 — 던지지 않고(try/catch), 기다리지 않는다(setImmediate).
//   ④ 가맹점이 자기 몰 것만 — 토큰의 몰 = 보고 있는 몰, 레벨 40, 샵고 가맹점. 본사 메뉴에는 없다(2026-12-28).
//   ⑤ 글은 몰 이름 · 건수 · 관리자 주소 세 줄. 건수는 관리자 메뉴 숫자와 같은 처리 대기 건수.
// 백엔드 모듈은 가져오기만 해도 DB 에 붙으므로(config/db-pool) 소스를 읽어서 본다.

let pass = 0, fail = 0;
const t = (name, cond, 보기 = '') => { if (cond) { pass++; console.log('  ok  ' + name); } else { fail++; console.log('  FAIL ' + name + (보기 ? '\n       ' + 보기 : '')); } };
const 읽기 = (p) => fs.readFileSync(p, 'utf8').replace(/\r/g, '');

const 모듈원문 = 읽기(BACK_ROOT + 'utils.js/order-alert.js');
const 모듈 = 주석제거(모듈원문);
const 결제 = 주석제거(읽기(BACK_ROOT + 'controllers/pay.controller.js'));
const 컨트롤러 = 주석제거(읽기(BACK_ROOT + 'controllers/order_alert.controller.js'));
const 마이그레이션 = 읽기(BACK_ROOT + 'migrations/2026-12-11_alimtalk.sql');
const 메뉴 = 읽기(FRONT_ROOT + 'src/layouts/manager/nav/config-navigation.js');

// 함수 본문 잘라 오기(다음 최상위 선언 전까지)
const 본문 = (src, 머리) => {
    const i = src.indexOf(머리);
    if (i < 0) return '';
    const 다음 = src.slice(i + 머리.length).search(/\n(async function |function |const [^\s=]+ = |export )/);
    return 다음 < 0 ? src.slice(i) : src.slice(i, i + 머리.length + 다음);
};

console.log('① 결제 확정 지점');
t('pay.controller 가 새주문알림예약을 가져온다', /import \{ 새주문알림예약 \} from "\.\.\/utils\.js\/order-alert\.js"/.test(결제));
const 포스페이 = 본문(결제, 'async function settleForspayTransaction');
t('포스페이 단건: 원자적 확정(affectedRows) 뒤에 부른다',
    포스페이.indexOf('새주문알림예약(transId)') > 포스페이.indexOf('if (!settleRes?.affectedRows)') && 포스페이.includes('if (!settleRes?.affectedRows)'));
const 묶음 = 본문(결제, 'async function 묶음정산');
t('포스페이 묶음: 실제로 바꾼 주문이 있을 때 한 번', /바꾼수 \+= 1;/.test(묶음) && /if \(바꾼수 > 0\) 새주문알림예약\(trx\.id\);/.test(묶음) && (묶음.match(/새주문알림예약\(/g) || []).length === 1);
const 페이레터 = 본문(결제, 'async function settlePayletterTransaction');
t('페이레터: 확정 뒤에 부른다', 페이레터.indexOf('새주문알림예약(transId)') > 페이레터.indexOf("trx_status: 5"));
const 통지 = 본문(결제, '  result: async (req, res, next) => {');
t('PG 통지(result): 원자적 확정 뒤에 부른다', 통지.indexOf('새주문알림예약(id)') > 통지.indexOf('if (!markRes?.affectedRows)') && 통지.includes('if (!markRes?.affectedRows)'));
t('fintree(4): 승인 성공에서 부른다', /새주문알림예약\(trans_id\);\s*\n\s*return response\(req, res, 100, "success", \{\s*\n\s*id: trans_id/.test(결제));
t('부르는 곳은 다섯 군데', (결제.match(/새주문알림예약\(/g) || []).length === 5, `지금 ${(결제.match(/새주문알림예약\(/g) || []).length}곳`);

console.log('② 한 번만');
t('기록 테이블에 결제 단위 UNIQUE', /UNIQUE KEY uq_alimtalk_once \(brand_id, kind, ref\)/.test(마이그레이션));
t('기록은 INSERT IGNORE 로 잡고, 못 잡으면 보내지 않는다', /INSERT IGNORE INTO alimtalk_logs/.test(모듈) && /if \(!id\) return 'duplicate';/.test(모듈));
t('묶음은 묶음 번호(G), 단건은 주문 id(T)로 한 줄', /const ref = trx\.pay_group \? `G\$\{trx\.pay_group\}` : `T\$\{trx\.id\}`;/.test(모듈));
t('설정은 기본 꺼짐', /new_order_on\s+TINYINT\(1\) NOT NULL DEFAULT 0/.test(마이그레이션));
t('보낼 설정이 없으면 기록도 남기지 않는다(옛 주문이 몰려 나가지 않게)', /if \(!알림준비상태\(\)\.ready\) return 'not_ready';/.test(본문(모듈, 'export const 새주문알림 = async')));

console.log('③ 결제를 막지 않는다');
const 알림 = 본문(모듈, 'export const 새주문알림 = async');
t('새주문알림은 전체를 try/catch 로 감싼다', /=> \{\s*\n\s*try \{/.test(알림) && /\} catch \(e\) \{/.test(알림));
t('새주문알림예약은 기다리지 않는다(setImmediate)', /setImmediate\(\(\) => \{ 새주문알림\(/.test(본문(모듈, 'export const 새주문알림예약')));
t('결제 쪽에서 await 하지 않는다', !/await 새주문알림예약/.test(결제));
t('보내자 호출에 시간 제한', /timeout: 기다림/.test(모듈) && /const 기다림 = \d+;/.test(모듈));

console.log('④ 가맹점이 자기 몰 것만');
const 라우트 = 주석제거(읽기(BACK_ROOT + 'routes/order_alert.route.js'));
const 화면 = 주석제거(읽기(FRONT_ROOT + 'src/pages/manager/settings/order-alert.js'));
const 내몰 = 본문(컨트롤러, 'const 내몰 = async');
const 핸들러들 = 컨트롤러.split(/\n\s{4}(?=[a-zA-Z]+: async \(req, res, next\) => \{)/).slice(1);
t('API 네 개 모두 내몰() 을 거치고, 아니면 바로 끝낸다', 핸들러들.length === 4 && 핸들러들.every((s) => /^[a-zA-Z]+: async[^\n]*\n\s*try \{\s*\n\s*const 몰 = await 내몰\(req, res\);\s*\n\s*if \(!몰\) return;/.test(s)), `핸들러 ${핸들러들.length}개`);
t('내몰: 레벨 40 + 보고 있는 몰 + 그 몰에 쓸 수 있는 사람', /checkLevel\(req\.cookies\.token, 40, res\)/.test(내몰) && /checkDns\(req\.cookies\.dns\)\?\.id/.test(내몰) && /!canWriteBrand\(decode_user, brand_id\)\) \{\s*\n\s*await lowLevelException\(req, res\);\s*\n\s*return null;/.test(내몰));
t('내몰: 샵고 가맹점만(우리 문자 계정으로 나간다)', /if \(!isShopgoMerchant\(brand\)\) \{[\s\S]*?return null;/.test(내몰));
t('몰 번호를 요청에서 받지 않는다', !/req\.(params|body|query)\??\.(brand_id|id)\b/.test(컨트롤러) && !/route\('[^']*:/.test(라우트));
t('기록의 주문번호도 같은 몰 것만', /ON t\.id=l\.trans_id AND t\.brand_id=l\.brand_id/.test(컨트롤러));
const 메뉴줄 = "...(isShopgoMerchant(themeDnsData) ? [{ title: '새 주문 알림', path: PATH_MANAGER.settings.orderAlert }] : []),";
const 본사목록 = 메뉴.slice(메뉴.indexOf('if (isMasterSite()) {'), 메뉴.indexOf("'혜택 안내(전 가맹점)'"));
t('메뉴는 가맹점 설정관리 아래 한 번, 본사 목록에는 없다', 메뉴.split(메뉴줄).length === 2 && 메뉴.indexOf(메뉴줄) > 메뉴.indexOf("title: '설정관리'") && !/새 주문 알림/.test(본사목록) && 메뉴.split("'새 주문 알림'").length === 2);
t('그 화면에 있어도 「설정관리」가 펼쳐져 있다', /title: '설정관리',\s*\n\s*path: PATH_MANAGER\.settings\.default \+ `\/\$\{themeDnsData\?\.id\}`,\s*\n\s*activePath: PATH_MANAGER\.settings\.root,/.test(메뉴)
    && ['vertical', 'mini'].every((k) => /useActiveLink\(data\.activePath \|\| data\.path\)/.test(읽기(FRONT_ROOT + `src/components/nav-section/${k}/NavList.js`))));
const 준비목록 = 주석제거(읽기(FRONT_ROOT + 'src/views/manager/dashboards/OnboardingChecklist.js'));
t('오픈 준비 목록에 「새 주문 알림 켜기」 — 켜야 완료, 필수는 아님, 못 보는 계정에는 없음', /알림 !== '없음' \? \[\{ key: 'order-alert', label: '새 주문 알림 켜기', tag: '권장', note: '[^']+', done: 알림 === true, route: '\/manager\/settings\/order-alert' \}\]/.test(준비목록) && /\.catch\(\(\) => \{ if \(alive\) set알림\('없음'\); \}\)/.test(준비목록));
const 가이드 = 읽기(FRONT_ROOT + 'src/components/manager/guideContent.js');
t('이용가이드 「쇼핑몰 오픈까지」 7번에 있다', /id: 'order-alert', part: 1, no: '7'/.test(가이드) && 가이드.indexOf("id: 'order-alert'") < 가이드.indexOf("part: 2, badge"));
t('옛 본사 화면 파일은 없다', !fs.existsSync(FRONT_ROOT + 'src/pages/manager/alimtalk.js') && !fs.existsSync(BACK_ROOT + 'controllers/alimtalk.controller.js'));
t('시험 문자는 저장된 번호로만(저장 전에는 단추가 잠긴다)', /disabled=\{!info\.ready \|\| 바뀜 \|\| !info\.phones\?\.length\}/.test(화면) && /axios\.post\('\/api\/order-alert\/test'\)/.test(화면));

console.log('⑤ 글');
const 글식 = 모듈원문.match(/export const 새주문글 = (\(\{[\s\S]*?\}\) => \[[\s\S]*?\]\.join\('\\n'\));/)?.[1];
const 수글식 = 모듈원문.match(/const 수글 = (.+);/)?.[1];
const 새주문글 = 글식 && 수글식 ? new Function('수글', `return ${글식};`)(new Function(`return ${수글식};`)()) : () => '';
const 보기 = 새주문글({ 몰: '해담수산', 신규주문: 1, 취소요청: 0, 주소: 'haedam.shopgo.co.kr/manager' });
t('몰 이름 · 건수 · 관리자 주소 세 줄', 보기 === '[SHOPGO] 해담수산\n신규주문 1건 · 취소요청 0건\nhttps://haedam.shopgo.co.kr/manager', JSON.stringify(보기));
t('몰 이름에 줄바꿈이 있어도 한 줄', 새주문글({ 몰: ' 우리\n몰 ', 신규주문: 1234, 취소요청: null, 주소: 'a.b' }) === '[SHOPGO] 우리 몰\n신규주문 1,234건 · 취소요청 0건\nhttps://a.b');
const 바이트식 = 모듈원문.match(/export const 문자바이트 = \(글\) => (.+);/)?.[1];
const 바이트 = 바이트식 ? new Function('글', `return ${바이트식};`) : () => 999;
t('짧은 몰 이름이면 짧은 문자(90바이트) 한 통', 바이트(보기) <= 90 && 바이트('가\na') === 5, `${바이트(보기)}바이트`);
t('90바이트를 넘으면 장문으로(잘리지 않게)', /const 장문 = 문자바이트\(글\) > 90;/.test(모듈) && /msg_type: 장문 \? 'lms' : 'sms'/.test(모듈));
t('보내는 곳은 문자 API, 번호는 쉼표로 한 번에', /\/api\/msg\/v1\/send/.test(모듈) && /receiver: 받는번호\.join\(','\)/.test(모듈) && !/api\/alimtalk/.test(모듈));
const 채움 = 본문(모듈, 'const 지금글 = async');
t('건수는 처리대기건수(관리자 메뉴와 같은 식)', /const 건수 = await 처리대기건수\(brand_id\);/.test(채움) && /신규주문: 건수\.paid, 취소요청: 건수\.cancel_request, 주소: 관리자주소\(brand\?\.dns\)/.test(채움)
    && /import \{ 처리대기건수 \} from '\.\/order-counts\.js';/.test(모듈));
const 새주문본문 = 본문(모듈, 'export const 새주문알림 = async');
const 시험 = 본문(모듈, 'export const 시험알림 = async');
t('새 주문과 시험 발송이 같은 글을 보낸다', /글: await 지금글\(trx\.brand_id\)/.test(모듈) && /const 글 = await 지금글\(brand_id\);/.test(시험)
    && [새주문본문, 시험].every((s) => /await 문자보내기\(\{ 받는번호: 설정\.phones, 글 \}\)/.test(s)));

console.log('관리자 주소');
const 주소식 = 모듈원문.match(/export const 관리자주소 = \(dns\) => \{([\s\S]*?)\n\};/);
const 관리자주소 = 주소식 ? new Function('dns', 주소식[1]) : () => '';
t('관리자 주소: 몰 주소 + /manager', 관리자주소('haedam.shopgo.co.kr') === 'haedam.shopgo.co.kr/manager' && 관리자주소('https://Mall.Example.com/') === 'mall.example.com/manager', 관리자주소('haedam.shopgo.co.kr'));
t('관리자 주소: 몰 주소가 이상하면 샵고 첫 화면', 관리자주소('promised') === 'shopgo.co.kr' && 관리자주소('') === 'shopgo.co.kr' && 관리자주소('a b.com') === 'shopgo.co.kr');

console.log('받을 번호');
const 식 = (모듈원문.match(/export const 휴대폰인가 = \(v\) => (\/.+?\/)\.test/) || [])[1];
const 정규 = 식 ? new RegExp(식.slice(1, -1)) : null;
const 맞다 = (v) => 정규 && 정규.test(String(v).replace(/[^0-9]/g, ''));
t('010 은 11자리만', 맞다('010-1234-5678') && !맞다('010-1234-567'));
t('011·016~019 는 10~11자리', 맞다('011-123-4567') && 맞다('019-1234-5678'));
t('유선·대표번호는 안 된다', !맞다('02-123-4567') && !맞다('1588-0000') && !맞다('070-8080-3499'));

console.log(`\n통과 ${pass} / 실패 ${fail}`);
process.exit(fail ? 1 : 0);
