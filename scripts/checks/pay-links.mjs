import fs from 'fs';
import { BACK_ROOT, FRONT_ROOT, 주석제거 } from './_roots.mjs';

// 관리자 「링크결제」(2026-12-28) — 지켜야 할 것을 붙잡아 둔다.
//   ① 자기 몰 관리자만, 링크결제를 끄지 않은 샵고 가맹점만. 메뉴는 결제키에 권한이 있으면 저절로 생긴다.
//   ② 살아 있는 링크는 한 건에 하나 — 다시 보내기는 앞 링크를 닫은 뒤에만 만든다. 같은 요청이 두 번 와도 하나.
//   ③ 결제완료는 포스페이 거래 조회로만, 한 번만. 통지 본문은 믿지 않는다.
//   ④ 환불은 한 번에 하나씩. 답을 못 받으면 「실패」라고 하지 않고 취소 기록을 본다.
//   ⑤ 링크 주소와 손님 정보가 새지 않는다 — 주소는 만든 응답에만, 이름·번호·메일은 암호화.
//   ⑥ 보내는 방법은 문자·메일·링크만 셋 중 하나. 고른 방법으로만 나가고, 메일에는 손님 이름·메모가 없다.

let pass = 0, fail = 0;
const t = (name, cond) => { if (cond) { pass++; console.log('  ok  ' + name); } else { fail++; console.log('  FAIL ' + name); } };
const 읽기 = (p) => fs.readFileSync(p, 'utf8').replace(/\r/g, '');
const 뒤 = (s, p) => 주석제거(읽기(BACK_ROOT + p));
const 컨트롤러 = 뒤('', 'controllers/pay_link.controller.js'), 반영 = 뒤('', 'utils.js/payments/merchant-link.js');
const 링크 = 뒤('', 'utils.js/payments/forspay-link.js'), 결제 = 뒤('', 'controllers/pay.controller.js');
const 메일 = 뒤('', 'utils.js/payments/link-mail.js'), 우체 = 뒤('', 'utils.js/mail.js');
const 표 = 읽기(BACK_ROOT + 'migrations/2026-12-28_merchant_pay_links.sql'), 암호 = 뒤('', 'utils.js/pii.js'), 경로 = 뒤('', 'routes/pay_link.route.js');
const 화면 = 주석제거(읽기(FRONT_ROOT + 'src/pages/manager/orders/pay-links.js')), 메뉴 = 읽기(FRONT_ROOT + 'src/layouts/manager/nav/config-navigation.js');
const 토막 = (src, 머리, 끝) => { const i = src.indexOf(머리); if (i < 0) return ''; const j = src.indexOf(끝, i + 머리.length); return src.slice(i, j < 0 ? undefined : j); };
const 순서 = (s, ...것) => { let i = -1; for (const x of 것) { const j = s.indexOf(x, i + 1); if (j < 0) return false; i = j; } return true; };

console.log('① 권한');
const 내몰 = 토막(컨트롤러, 'const 내몰', 'const 실패');
t('레벨 40 · 보고 있는 몰 = 토큰의 몰', /checkLevel\(req\.cookies\.token, 40, res\)/.test(내몰) && /canWriteBrand\(decode_user, brand_id\)/.test(내몰));
t('샵고 가맹점이고 링크결제를 끄지 않은 몰만', /isShopgoMerchant\(brand\)/.test(내몰) && /!creds\?\.link_on/.test(내몰));
const 길 = [...경로.matchAll(/payLinkCtrl\.(\w+)/g)].map((m) => m[1]);
t('여섯 가지 요청이 모두 내몰() 을 먼저 거친다', 길.length === 6 && 길.every((k) => /^\s*try \{\s*const 몰 = await 내몰\(req, res\);\s*if \(!몰\) return;/.test(토막(컨트롤러, `    ${k}: async (req, res, next) => {`, '\n    },').split('=> {').slice(1).join('=> {'))));
t('한 줄을 읽을 때 늘 몰 번호를 같이 본다', /WHERE id=\? AND brand_id=\? AND made=1/.test(반영));
t('메뉴는 링크결제를 쓸 수 있는 샵고 가맹점에만', /링크결제몰인가/.test(메뉴) && /payLinks/.test(메뉴));

const 허용 = 뒤('', 'utils.js/payments/forspay-allowed.js');
t('켜짐: 본사가 끄지 않았고 결제키에 권한이 있을 때(결제키마다 따로 적는다)', /if \(켬 === false\) return null;/.test(허용) && /createHash\('sha256'\)\.update\(String\(app_key\)\)/.test(허용) && /\[951, 1000\]\.includes/.test(허용));
t('권한 확인은 손님 응답을 기다리게 하지 않는다', /\n    if \([^\n]*링크권한다시초[^\n]*\) 링크권한다시확인\(/.test(허용) && !/await 링크권한다시확인/.test(허용));

console.log('② 링크는 하나');
t('요청번호가 몰마다 하나뿐(표의 UNIQUE + INSERT IGNORE)', /UNIQUE KEY uk_req \(brand_id, req_key\)/.test(표) && /INSERT IGNORE INTO merchant_pay_links/.test(컨트롤러));
t('화면이 보낼 때마다 요청번호를 붙인다', (화면.match(/req_key:/g) || []).length === 2);
const 다시 = 토막(컨트롤러, 'resend: async', '    close: async');
t('다시 보내기: 잠그고 → 이미 다시 보냈는지 → 결제됐는지 → 앞 링크 닫기 → 새로 만들기', 순서(다시, '이름잠금(', 'if (뒤) return', '?.paid_at) return', '열린링크닫기(', 'if (닫음.paid) return', 'if (!닫음.ok) return', '만들고보내기('));

console.log('③ 결제 반영');
const 결제반영 = 토막(반영, 'export const 가맹점결제반영', 'const 환불맞춤');
t('승인 · 링크 번호 · 금액이 모두 맞을 때만', /승인\?\.status !== 'approved' \|\| String\(승인\?\.ord_num \?\? ''\) !== String\(row\.link_ord\) \|\| Number\(승인\?\.amount\) !== Number\(m\.amount\)/.test(결제반영));
t('한 번만 바뀌고, 바꾼 쪽만 알림을 보낸다', 순서(결제반영, 'AND paid_at IS NULL', 'affectedRows) > 0', '링크결제알림예약('));
t('통지: 서명 확인 뒤에, 본문 금액·상태를 쓰지 않는다', 순서(결제, '관리자링크 = !!링크줄', 'forspayVerifySig(', 'if (관리자링크) {', '가맹점취소통지(링크줄', '링크결제반영(링크줄') && !/body\.(amount|status)/.test(토막(결제, 'if (관리자링크) {', '\n      }')));

console.log('④ 환불');
const 환불 = 토막(반영, 'export const 가맹점환불', 'export const 가맹점취소통지');
t('잠그고 → 포스페이 취소 합계와 맞추고 → 확인 중이면 멈추고 → 남은 금액을 보고 → 기록하고 → 환불', 순서(환불, '이름잠금(', '환불맞춤(m, app_key)', '전.확인중', 'amount > 남음', 'INSERT INTO merchant_pay_link_refunds', 'await cancelTransaction('));
t('오류가 나면 취소 기록을 보고 정하고, 모르면 unknown', 순서(토막(환불, '} catch (e) {\n        const code', '})) ??'), 'getCancelRecords(', '됐음()', "마침('unknown')"));

console.log('⑤ 새지 않게');
t('이름·번호·메일·메모 암호화', /merchant_pay_links: \{\s*enc: \['buyer_name', 'phone', 'email', 'memo'\]/.test(암호));
t('표에 링크 주소 칸이 없다', !/^\s*(url|link_url)\s/m.test(표));
t('기록에 주소·번호·메일·이름을 남기지 않는다', [컨트롤러, 반영, 메일].every((s) => (s.match(/logger\.\w+\([^\n]*/g) || []).every((x) => !/\.url|phone|email|buyer|memo/.test(x))));
t('메일 업체 오류 글에서 메일 주소를 가리고 남긴다', (우체.match(/logger\.error\([^\n]*/g) || []).length > 0 && /replace\([^\n]*@[^\n]*\)/.test(우체));
const 보낼것 = 토막(컨트롤러, 'const 보낼것 = {', '};');
t('메모는 손님 문자·메일과 포스페이로 나가지 않는다', 보낼것.length > 0 && ![보낼것, 토막(컨트롤러, '링크 = await 링크만들기(', ');'), 토막(컨트롤러, 'sms = await 링크문자보내기(', ');'), 토막(컨트롤러, 'mail = await 링크메일보내기(', ');')].some((x) => !x || /memo|메모/.test(x)));
t('손님 이름은 문자·메일에 넣지 않는다', !/buyer/.test(보낼것) && !/buyer|memo/.test(메일));
t('결제 내용에 인터넷 주소를 넣지 못한다', /주소꼴\.test\(item_name\)/.test(컨트롤러));

console.log('⑥ 보내는 방법 셋');
t('화면: 문자·메일·링크만 띄우기 셋, 보내기와 다시 보내기가 같은 칸을 쓴다', ['sms', 'mail', 'link'].every((k) => new RegExp(`\\n  ${k}: \\{`).test(토막(화면, 'const 방법 = {', '\n};'))) && (화면.match(/\{방법고르기\(/g) || []).length === 2);
t('화면: 고른 방법을 서버에 보낸다', (화면.match(/\bby[:,]/g) || []).length >= 2);
const 보낼곳 = 토막(컨트롤러, 'const 보낼곳 = ', '\n};');
t('서버: 문자를 고르면 번호만, 메일을 고르면 메일만, 링크만이면 둘 다 비운다', /by === 'sms'\) return 휴대폰인가\(phone\) \? \{ phone, email: '' \}/.test(보낼곳) && /by === 'mail'\) return 메일주소인가\(email\) \? \{ phone: '', email \}/.test(보낼곳) && /return \{ phone: '', email: '' \};/.test(보낼곳));
t('서버: 연락처가 있을 때만 보낸다', /if \(값\.phone\) sms = await 링크문자보내기\(/.test(컨트롤러) && /if \(값\.email\) mail = await 링크메일보내기\(/.test(컨트롤러));
t('메일: 결제 내용·몰 이름의 태그를 글자로 바꾼다', /안전\(몰\)/.test(메일) && /안전\(v\)/.test(메일) && /안전\(url\)/.test(메일));
t('정기 확인은 손님 주문의 링크를 먼저 본다', /ORDER BY \(\$\{관리자것식\}\) ASC, l\.checked_at ASC/.test(링크));

console.log(`\n${pass}/${pass + fail} 통과`);
process.exit(fail ? 1 : 0);
