import { readFileSync } from 'fs';
import { FRONT_ROOT, BACK_ROOT, 백엔드있음 } from './_roots.mjs';

// 링크결제(2026-12-23) — 주문서에서 「링크결제」를 고르면 결제창 대신 결제 링크를 주고, 결제되면 주문을 결제완료로 바꾼다.
//   돈이 걸린 약속:
//   · 켠 몰에만 보인다(링크결제 권한이 없는 키로 고르면 결제가 안 된다)
//   · 결제완료는 거래조회 + 이 주문에 우리가 만든 링크 기록이 있을 때만
//   · 취소·환불·대조는 링크 번호로(우리 주문번호로 물으면 포스페이가 모른다)
//   · 링크가 살아 있는 주문은 버려진 결제대기로 정리하지 않는다. 앞 링크를 닫지 못하면 새 링크를 만들지 않는다(두 번 결제)
//   · 링크 주소는 주소창·서버 기록에 남기지 않는다

const 읽기 = (root, p) => readFileSync(root + p, 'utf8').replace(/\r\n/g, '\n');
let pass = 0, fail = 0;
const t = (name, cond) => { if (cond) { pass++; console.log('  ok  ' + name); } else { fail++; console.log('  FAIL ' + name); } };

// ── 화면 ───────────────────────────────────────────────────────────────────
const util = 읽기(FRONT_ROOT, 'src/utils/shop-util.js');
const 링크 = 읽기(FRONT_ROOT, 'src/utils/pay-link.js');
const 화면 = 읽기(FRONT_ROOT, 'src/views/shop/order/PayLinkView.js');
const 주문서 = 읽기(FRONT_ROOT, 'src/views/shop/order/OrderSheet.js');
const 모듈 = 읽기(FRONT_ROOT, 'src/pages/manager/settings/payment-modules/[edit_category]/[id].js');
const 목록 = 읽기(FRONT_ROOT, 'src/utils/format.js');

t('링크결제는 결제창(팝업)을 열지 않는다 — 단건·여러 곳 둘 다', (util.match(/if \(!isMobile && pay_method !== 'link'\)/g) || []).length === 2);
t('링크 응답이면 기다리는 화면으로 — 단건·여러 곳 둘 다', (util.match(/res\.checkout_mode === 'payment_link'/g) || []).length === 2 && (util.match(/링크화면으로\(res, /g) || []).length === 2);
t('주소창에는 주문번호만 싣는다', /링크화면주소 = \(ord_num\) => `\/shop\/auth\/pay-link\?ord_num=\$\{encodeURIComponent\(String\(ord_num\)\)\}`/.test(링크) && !/localStorage/.test(링크));
t('화면: 결제되면 결제 결과 화면으로(장바구니 정리는 그쪽)', 화면.includes('router.replace(`/shop/auth/pay-result?result_cd=0000&ord_num='));
t('화면: 새 링크를 받는 사이 온 늦은 답은 버린다', /if \(!r\.ok \|\| 지금주소\.current !== 보낸주소\) return;/.test(화면));
t('화면: 다른 탭이 새 링크를 받았으면 이 화면 링크는 닫힌 것으로', /Number\(s\.issue\) !== Number\(링크\.번째\)/.test(화면));
t('화면: 링크가 살아 있을 때만 QR·복사를 보인다', /const 링크보임 = 기다림 && !끝난링크;/.test(화면) && /\{링크보임 && \(\s*<Stack[\s\S]{0,200}QRCodeCanvas|\{링크보임 && \([\s\S]{0,300}QRCodeCanvas/.test(화면));
t('화면: 결제는 새 탭에서(이 화면이 남아 결제를 확인한다)', /href=\{링크\.url\} target="_blank" rel="noopener noreferrer"/.test(화면));
t('주문서: 링크결제면 「결제 링크 받기」', /translate\(링크결제임 \? '결제 링크 받기' : '결제하기'\)/.test(주문서));
t('관리자: 켜야 보이고(optIn), 저장할 때 다른 설정을 지우지 않는다', /key: 'link'[^\n]*optIn: true/.test(목록) && /return !m\.pending && !m\.optIn;/.test(모듈) && /JSON\.stringify\(\{ \.\.\.forspayCfg, methods \}\)/.test(모듈));

// 화면 문구가 다섯 사전에 다 있다(translate(변수) 로 넘기는 문구라 ui-i18n 이 못 본다)
const 사전 = (f) => { const s = 읽기(FRONT_ROOT, `src/locales/langs/${f}.js`); return (k) => s.includes(`${JSON.stringify(k)}:`); };
const 문구 = new Set([...화면.matchAll(/(?:제목|글): '([^']+)'/g), ...화면.matchAll(/translate\('([^']+)'\)/g), ...화면.matchAll(/set안내\(r\.message \|\| '([^']+)'\)/g)].map((m) => m[1]));

if (백엔드있음) {
  // ── 서버 ─────────────────────────────────────────────────────────────────
  const mod = 읽기(BACK_ROOT, 'utils.js/payments/forspay-link.js');
  const pay = 읽기(BACK_ROOT, 'controllers/pay.controller.js');
  const al = 읽기(BACK_ROOT, 'utils.js/payments/forspay-allowed.js');
  const grp = 읽기(BACK_ROOT, 'utils.js/pay-group.js');
  const rec = 읽기(BACK_ROOT, 'scripts/forspay-reconcile.mjs');
  const 정리 = 읽기(BACK_ROOT, 'utils.js/schedules/cleanup-abandoned.js');
  const 일정 = 읽기(BACK_ROOT, 'utils.js/schedules/index.js');
  const can = 읽기(BACK_ROOT, 'utils.js/cancel.js');
  const 이전 = 읽기(BACK_ROOT, 'migrations/2026-12-23_forspay_payment_links.sql');
  const 라우트 = 읽기(BACK_ROOT, 'routes/pay.route.js');

  t('켠 몰에만 보이고, 만들 때도 서버가 다시 본다', /if \(m\.optIn\) return mc\?\.enabled === true;/.test(al) && /if \(!creds\?\.link_on \|\| !\(await 링크준비됨\(\)\)\)/.test(pay));
  t('정산: 우리가 이 주문에 만든 링크의 승인만 받는다(단건·묶음)', (pay.match(/const 링크번호 = await 링크승인번호\(trx, txn\);/g) || []).length === 2
    && /row\.pay_ord === 우리결제번호\(trx\) && Number\(row\.brand_id\) === Number\(trx\?\.brand_id\)/.test(mod));
  t('취소·대조는 링크 번호로', /trx\?\.pay_link_ord \|\| trx\?\.pay_group \|\| trx\?\.ord_num/.test(grp) && /t\?\.pay_link_ord \|\| t\?\.pay_group \|\| t\?\.ord_num/.test(rec) && /pay_link_ord/.test(can));
  t('취소 통지: 이 주문의 결제가 아닌 링크면 주문을 건드리지 않는다', /if \(링크줄 && String\(trx\.pay_link_ord \?\? ''\) !== ord\) \{/.test(pay));
  t('기다리는 화면 요청은 token 이 맞아야 한다', /if \(!ord \|\| !링크토큰맞나\(ord, req\.body\?\.token\)\) return \{\};/.test(pay) && /timingSafeEqual/.test(mod));
  t('앞 링크를 닫지 못하면 새 링크를 만들지 않는다', /if \(닫음\.paid\) return \{ state: 'paid' \};\n    if \(!닫음\.ok\) return 닫음;\n    try \{\n        return \{ state: 'waiting'/.test(mod));
  t('링크 주소는 저장하지 않는다', !/\burl\b/i.test(이전.replace(/--.*$/gm, '')) && !/INSERT[\s\S]{0,300}\burl\b/.test(mod));
  t('살아 있는 링크의 주문은 정리에서 뺀다', /링크살아있음식/.test(정리) && Number(mod.match(/링크유효분 = (\d+)/)?.[1]) < 60);
  t('1분마다 확인한다(화면을 닫아도 결제가 반영된다)', /링크정기확인실행\(\)/.test(일정));
  t('길 이름이 /:trx_type 보다 앞에 있다', ['status', 'reissue', 'close'].every((k) => 라우트.indexOf(`/forspay/link/${k}`) > 0 && 라우트.indexOf(`/forspay/link/${k}`) < 라우트.indexOf(".route('/:trx_type')")));
  t('조회 한도: 한 링크 최소 10초, 많으면 더 뜸하게(키당 분당 60회)', /Math\.max\(10, \(Number\(c\?\.n\) \|\| 0\) \* 4\)/.test(mod));
  for (const m of mod.matchAll(/message: '([^']+)'|const (?:지금못함|결제중|잠금중|지난주문) = '([^']+)'/g)) 문구.add(m[1] || m[2]);
}
for (const l of ['ko', 'en', 'ja', 'cn', 'es']) {
  const 있나 = 사전(l); const 없음 = [...문구].filter((k) => !있나(k));
  t(`${l} 사전에 링크결제 문구 ${문구.size}개가 다 있다${없음.length ? ' — 빠짐: ' + 없음.join(' · ') : ''}`, 문구.size > 25 && 없음.length === 0);
}

console.log(`\n통과 ${pass} / 실패 ${fail}`);
process.exit(fail ? 1 : 0);
