import fs from 'fs';
import { BACK_ROOT, FRONT_ROOT, 주석제거 } from './_roots.mjs';

// 가맹점 새 주문 알림톡(2026-12-11) — 지켜야 할 것을 붙잡아 둔다.
//   ① 결제가 확정되는 곳마다 알림을 부른다(빠지면 그 결제수단만 조용히 알림이 안 간다).
//   ② 같은 결제에 두 번 보내지 않는다 — 기록 테이블 UNIQUE + INSERT IGNORE.
//   ③ 알림이 결제를 막지 않는다 — 던지지 않고(try/catch), 기다리지 않는다(setImmediate).
//   ④ 본사만 — API 는 requireMasterManager, 메뉴는 본사 목록에만.
//   ⑤ 템플릿은 몰 이름 + 건수 한 줄(변수 세 개), 관리자 주소는 「판매자센터 바로가기」 단추(2026-12-15 간소화).
//      건수는 관리자 메뉴 숫자와 같은 처리 대기 건수. 카카오 승인 글과 달라지면 발송이 거절된다.
// 백엔드 모듈은 가져오기만 해도 DB 에 붙으므로(config/db-pool) 소스를 읽어서 본다.

let pass = 0, fail = 0;
const t = (name, cond, 보기 = '') => { if (cond) { pass++; console.log('  ok  ' + name); } else { fail++; console.log('  FAIL ' + name + (보기 ? '\n       ' + 보기 : '')); } };
const 읽기 = (p) => fs.readFileSync(p, 'utf8').replace(/\r/g, '');

const 모듈원문 = 읽기(BACK_ROOT + 'utils.js/alimtalk.js');
const 모듈 = 주석제거(모듈원문);
const 결제 = 주석제거(읽기(BACK_ROOT + 'controllers/pay.controller.js'));
const 컨트롤러 = 주석제거(읽기(BACK_ROOT + 'controllers/alimtalk.controller.js'));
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
t('pay.controller 가 새주문알림예약을 가져온다', /import \{ 새주문알림예약 \} from "\.\.\/utils\.js\/alimtalk\.js"/.test(결제));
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
t('키가 빠졌으면 기록도 남기지 않는다(옛 주문이 몰려 나가지 않게)', /if \(!알림톡준비상태\(\)\.ready\) return 'not_ready';/.test(본문(모듈, 'export const 새주문알림 = async')));

console.log('③ 결제를 막지 않는다');
const 알림 = 본문(모듈, 'export const 새주문알림 = async');
t('새주문알림은 전체를 try/catch 로 감싼다', /=> \{\s*\n\s*try \{/.test(알림) && /\} catch \(e\) \{/.test(알림));
t('새주문알림예약은 기다리지 않는다(setImmediate)', /setImmediate\(\(\) => \{ 새주문알림\(/.test(본문(모듈, 'export const 새주문알림예약')));
t('결제 쪽에서 await 하지 않는다', !/await 새주문알림예약/.test(결제));
t('보내자 호출에 시간 제한', /timeout: 기다림/.test(모듈) && /const 기다림 = \d+;/.test(모듈));
t('토큰은 일 단위(분 단위 i 는 보내자가 거절)', /token\/create\/1\/d/.test(모듈) && !/token\/create\/\d+\/i/.test(모듈));

console.log('④ 본사만');
const 핸들러수 = (컨트롤러.match(/^\s{4}[a-zA-Z]+: async \(req, res, next\) => \{/gm) || []).length;
t('API 네 개 모두 requireMasterManager(레벨 40)', 핸들러수 === 4 && (컨트롤러.match(/await requireMasterManager\(req, res, 최소레벨\)/g) || []).length === 4 && /const 최소레벨 = 40;/.test(컨트롤러), `핸들러 ${핸들러수}개`);
t('대상 몰은 본사 아래 몰만', (컨트롤러.match(/await 우리몰인가\(brand_id, master\)/g) || []).length === 3);
const 마스터시작 = 메뉴.indexOf('if (isMasterSite()) {');
const 마스터끝 = 메뉴.indexOf("'혜택 안내(전 가맹점)'");
const 위치 = 메뉴.indexOf("'/manager/alimtalk'");
t('메뉴는 본사 목록에만 한 번', 위치 > 마스터시작 && 위치 < 마스터끝 && 메뉴.split("'/manager/alimtalk'").length === 2);

console.log('⑤ 템플릿');
const 템플릿 = (모듈원문.match(/export const 새주문템플릿 = \[([\s\S]*?)\]\.join\('\\n'\);/) || [])[1] || '';
const 변수 = [...템플릿.matchAll(/#\{([^}]+)\}/g)].map((m) => m[1]);
t('변수는 쇼핑몰명·신규주문·취소요청 세 개', JSON.stringify(변수) === JSON.stringify(['쇼핑몰명', '신규주문', '취소요청']), JSON.stringify(변수));
t('첫 줄은 [SHOPGO] 몰 이름', /^\s*'\[SHOPGO\] #\{쇼핑몰명\}',/.test(템플릿));
t('건수 줄 한 줄(가운뎃점 U+00B7)', /'신규주문 #\{신규주문\}건 · 취소요청 #\{취소요청\}건',/.test(템플릿));
t('반품·교환 줄은 없다(우리 주문 상태에 없음 — 늘 0건이 된다)', !/반품|교환/.test(템플릿));
let 채운글 = '';
try {
    const 원본 = new Function(`return [${템플릿}].join('\\n');`)();
    채운글 = 원본.replace(/#\{([^}]+)\}/g, (_, k) => ({ 쇼핑몰명: '해담수산', 신규주문: '1', 취소요청: '0' })[k] ?? '');
} catch (e) { 채운글 = String(e); }
t('채운 글이 요청 모양 그대로', 채운글 === '[SHOPGO] 해담수산\n\n신규주문 1건 · 취소요청 0건', JSON.stringify(채운글));
t('단추: 이름 「판매자센터 바로가기」 고정, 링크 https:// + 관리자주소',
    /export const 새주문단추 = \{ name: '판매자센터 바로가기', 링크: 'https:\/\/#\{관리자주소\}' \};/.test(모듈원문));
t('보낼 때 웹링크 단추를 받는 사람마다 붙인다', /linkType: 'WL', linkMo: 단추링크, linkPc: 단추링크/.test(모듈) && /if \(단추\) 본문\[`button_\$\{i \+ 1\}`\] = 단추;/.test(모듈));
const 채움 = 본문(모듈, 'export const 새주문글만들기 = async');
t('보낼 때 건수는 처리대기건수(관리자 메뉴와 같은 식)', /const 건수 = await 처리대기건수\(trx\.brand_id\);/.test(채움)
    && ['쇼핑몰명:', '신규주문: 수글(건수.paid)', '취소요청: 수글(건수.cancel_request)', '관리자주소: 관리자주소(brand?.dns)'].every((k) => 채움.includes(k))
    && /import \{ 처리대기건수 \} from '\.\/order-counts\.js';/.test(모듈));
t('새 주문 알림이 단추 링크를 넘긴다', /알림톡보내기\(\{ 받는번호: 설정\.phones, 글, 단추링크 \}\)/.test(본문(모듈, 'export const 새주문알림 = async')));
const 시험 = 본문(모듈, 'export const 시험알림 = async');
t('시험 발송도 같은 건수·단추', /const 건수 = await 처리대기건수\(brand_id\);/.test(시험) && ['신규주문: 수글(건수.paid)', '취소요청: 수글(건수.cancel_request)', '관리자주소: 관리자주소(brand?.dns)'].every((k) => 시험.includes(k))
    && /알림톡보내기\(\{ 받는번호: 설정\.phones, 글, 단추링크 \}\)/.test(시험));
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
