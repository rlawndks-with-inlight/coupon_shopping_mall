import { readFileSync, existsSync, readdirSync, statSync } from 'fs';
import { FRONT_ROOT, BACK_ROOT, 백엔드있음, 주석제거 } from './_roots.mjs';

// 링크결제는 손님 화면에 없다(2026-12-28 사장님) — 관리자 「링크결제」에서만 만든다(그쪽 약속은 pay-links.mjs).
//   · 주문서 결제수단에 나오지 않고, 예전 화면이 보내와도 서버가 거절한다(조용히 신용카드로 넘어가지 않는다)
//   · 손님이 고를 수 있던 때 만든 링크의 결제 반영·취소·대조는 그대로 된다

const 읽기 = (root, p) => readFileSync(root + p, 'utf8').replace(/\r\n/g, '\n');
let pass = 0, fail = 0;
const t = (name, cond) => { if (cond) { pass++; console.log('  ok  ' + name); } else { fail++; console.log('  FAIL ' + name); } };
const 파일들 = (d) => readdirSync(FRONT_ROOT + d).flatMap((f) => { const p = `${d}/${f}`; return statSync(FRONT_ROOT + p).isDirectory() ? 파일들(p) : p.endsWith('.js') ? [p] : []; });

// ── 화면 ───────────────────────────────────────────────────────────────────
t('손님이 링크를 받아 기다리던 화면이 없다', !existsSync(FRONT_ROOT + 'src/pages/shop/auth/pay-link.js') && !existsSync(FRONT_ROOT + 'src/views/shop/order/PayLinkView.js'));
const 손님쪽 = ['src/views/shop', 'src/pages/shop', 'src/views/blog', 'src/pages/blog', 'src/components/dialog'].filter((d) => existsSync(FRONT_ROOT + d)).flatMap(파일들).concat('src/utils/shop-util.js');
const 남은곳 = 손님쪽.filter((p) => /payment_link|link_phone|forspay\/link|링크결제|결제 링크 받기/.test(주석제거(읽기(FRONT_ROOT, p))));
t(`손님 화면 ${손님쪽.length}개 파일에 링크결제가 없다${남은곳.length ? ' — ' + 남은곳.join(', ') : ''}`, 손님쪽.length > 50 && 남은곳.length === 0);
const 사전 = ['ko', 'en', 'ja', 'cn', 'es'].filter((l) => /"(링크결제|결제 링크 받기|새 링크 받기)":/.test(읽기(FRONT_ROOT, `src/locales/langs/${l}.js`)));
t('사전에 손님용 링크결제 문구가 남아 있지 않다', 사전.length === 0);
const 모듈 = 읽기(FRONT_ROOT, 'src/pages/manager/settings/payment-modules/[edit_category]/[id].js');
t('본사 결제모듈: 처음부터 켜져 있고(끄면 꺼짐), 저장할 때 다른 설정을 지우지 않는다', /key: 'link'[^\n]*adminOnly: true/.test(읽기(FRONT_ROOT, 'src/utils/format.js')) && /checked=\{forspayCfg\?\.methods\?\.link\?\.enabled !== false\}/.test(모듈) && /JSON\.stringify\(\{ \.\.\.forspayCfg, methods \}\)/.test(모듈));
t('관리자 메뉴·처리방침은 서버가 주는 pay_link 로 안다', /링크결제몰인가 = \(dns\) => !!dns\?\.pay_link;/.test(읽기(FRONT_ROOT, 'src/utils/pay-link.js')) && /dns_data\['pay_link'\] = data\?\.pay_link \?\? null;/.test(읽기(FRONT_ROOT, 'src/components/settings/SettingsContext.js')));

if (백엔드있음) {
  // ── 서버 ─────────────────────────────────────────────────────────────────
  const mod = 읽기(BACK_ROOT, 'utils.js/payments/forspay-link.js');
  const pay = 읽기(BACK_ROOT, 'controllers/pay.controller.js');
  const al = 읽기(BACK_ROOT, 'utils.js/payments/forspay-allowed.js');
  const fp = 읽기(BACK_ROOT, 'utils.js/payments/forspay.js');
  const shop = 읽기(BACK_ROOT, 'controllers/shop.controller.js');
  const grp = 읽기(BACK_ROOT, 'utils.js/pay-group.js');
  const rec = 읽기(BACK_ROOT, 'scripts/forspay-reconcile.mjs');
  const 정리 = 읽기(BACK_ROOT, 'utils.js/schedules/cleanup-abandoned.js');
  const can = 읽기(BACK_ROOT, 'utils.js/cancel.js');
  const 이전 = 읽기(BACK_ROOT, 'migrations/2026-12-23_forspay_payment_links.sql');

  const 수단 = fp.slice(fp.indexOf('export const FORSPAY_METHODS'), fp.indexOf('export const getForspayMethod'));
  t('손님 결제수단에 링크결제가 없다', /key: 'card'/.test(수단) && !/key: 'link'/.test(수단));
  const 거절 = pay.indexOf("if (pay_method === 'link') return response(req, res, -100,");
  t('예전 주문서가 보내오면 주문을 만들기 전에 거절한다', 거절 > pay.indexOf('  ready: async') && 거절 < pay.indexOf('여러곳주문(req, res, {', 거절) && 거절 < pay.indexOf('insertQuery(', 거절));
  t('손님용 요청 주소가 없다', !/forspay\/link/.test(읽기(BACK_ROOT, 'routes/pay.route.js')) && !/forspayLink|링크토큰/.test(pay + mod));
  const 설정 = al.slice(al.indexOf('export const 결제링크설정'));
  t('몰 설정 응답에는 켰는지와 문자·메일을 보낼 수 있는지만 싣는다(결제키·설정 없음)', /권한 === true \|\| \(권한 === null && 켬 === true\) \? \{ sms: 문자설정됨\(\), mail: 손님메일설정됨\(\) \} : null;/.test(설정)
    && shop.indexOf("data['pay_link'] = await 결제링크설정(") > 0 && shop.indexOf("data['pay_link'] = await 결제링크설정(") < shop.indexOf("data['payment_modules'] = 결제수단목록("));

  // 이미 만든 링크
  t('정산: 우리가 이 주문에 만든 링크의 승인만 받는다(단건·묶음)', (pay.match(/const 링크번호 = await 링크승인번호\(trx, txn\);/g) || []).length === 2
    && /row\.pay_ord === 우리결제번호\(trx\) && Number\(row\.brand_id\) === Number\(trx\?\.brand_id\)/.test(mod));
  t('취소·대조는 링크 번호로', /trx\?\.pay_link_ord \|\| trx\?\.pay_group \|\| trx\?\.ord_num/.test(grp) && /t\?\.pay_link_ord \|\| t\?\.pay_group \|\| t\?\.ord_num/.test(rec) && /pay_link_ord/.test(can));
  t('취소 통지: 이 주문의 결제가 아닌 링크면 주문을 건드리지 않는다', /if \(링크줄 && String\(trx\.pay_link_ord \?\? ''\) !== ord\) \{/.test(pay));
  t('링크 주소는 저장하지 않는다', !/\burl\b/i.test(이전.replace(/--.*$/gm, '')) && !/INSERT[\s\S]{0,300}\burl\b/.test(mod));
  t('살아 있는 링크의 주문은 정리에서 뺀다', /링크살아있음식/.test(정리));
  t('1분마다 확인한다(화면을 닫아도 결제가 반영된다)', /링크정기확인실행\(\)/.test(읽기(BACK_ROOT, 'utils.js/schedules/index.js')));

  // ── 문자(관리자가 보내는 링크) ─────────────────────────────────────────────
  const 문자 = 읽기(BACK_ROOT, 'utils.js/payments/link-sms.js');
  const 문자표 = 읽기(BACK_ROOT, 'migrations/2026-12-23_pay_link_sms.sql').replace(/--.*$/gm, '');
  t('문자: 링크·번호마다 24시간 100통 이상, 몰마다 따로 센다(몰 전체·접속 주소 한도 없음)', /문자한도 = \{ 링크: \d{3,}, 번호: \d{3,} \};/.test(문자) && /FROM pay_link_sms WHERE brand_id=\? AND /.test(문자) && !/ip_key=\?/.test(문자) && 순서(문자, 'INSERT INTO pay_link_sms', 'SUM(phone_key=?)'));
  t('문자: 번호·주소·글을 남기지 않는다', /phone_key CHAR\(64\)/.test(문자표) && !/\b(phone|receiver|url|msg)\b/.test(문자표) && /phone_key: blindIndex\(/.test(문자));
  t('문자: 답이 없으면 끊는다(화면이 멈추지 않게)', Number(문자.match(/기다림 = (\d+)/)?.[1]) <= 6000 && /timeout: 기다림/.test(문자));
}
function 순서(s, ...것) { let i = -1; for (const x of 것) { const j = s.indexOf(x, i + 1); if (j < 0) return false; i = j; } return true; }

console.log(`\n통과 ${pass} / 실패 ${fail}`);
process.exit(fail ? 1 : 0);
