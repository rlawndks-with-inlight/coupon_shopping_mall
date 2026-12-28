import fs from 'fs';
import { BACK_ROOT, 주석제거 } from './_roots.mjs';

// 문자 잔액 알림(2026-12-28) — 보내자 예치금이 줄거나 문자가 안 나가면 본사에 메일로 알린다.
//   바닥나면 문자만 조용히 멈추고 아무도 모르던 것을 막는다. 백엔드 모듈은 가져오면 DB 에 붙으므로 소스를 읽어서 본다.

let pass = 0, fail = 0;
const t = (name, cond) => { if (cond) { pass++; console.log('  ok  ' + name); } else { fail++; console.log('  FAIL ' + name); } };
const 읽기 = (p) => 주석제거(fs.readFileSync(BACK_ROOT + p, 'utf8').replace(/\r/g, ''));
const 모듈 = 읽기('utils.js/sms-balance.js');
const 알림 = 읽기('utils.js/order-alert.js');
const 링크 = 읽기('utils.js/payments/link-sms.js');
const 정기 = 읽기('utils.js/schedules/index.js');

t('기준은 5만 원·1만 원', /잔액기준 = \[50000, 10000\]/.test(모듈));
t('한 시간마다, 대표 프로세스에서만', /scheduleJob\("\d+ \d+ \* \* \* \*", async function \(\) \{\s*\n\s*if \(!isLeaderInstance\(\)\) return;\s*\n\s*await 잔액점검\(\);/.test(정기));
t('받는 곳: SMS_ALERT_TO, 비어 있으면 office@forspay.com(가맹점 신청 메일과 따로)', /process\.env\.SMS_ALERT_TO \?\? ''\)\.trim\(\) \|\| 'office@forspay\.com'/.test(모듈) && !/MAIL_TO/.test(모듈));
t('메일로 알린다(잔액이 없으면 문자는 못 간다)', /await sendMail\(/.test(모듈) && !/msg\/v1\/send/.test(모듈));
t('한 번만: 기록을 먼저 잡고 보낸다', /INSERT IGNORE INTO alimtalk_logs/.test(모듈) && /if \(!r\?\.affectedRows\) return 'duplicate';[\s\S]*await sendMail\(/.test(모듈));
t('메일이 실패하면 열쇠를 비켜 다음에 다시 보낸다', /SET status='failed', ref=\?/.test(모듈));
t('내보내는 글에서 긴 숫자(전화번호)를 가린다', /이유: \$\{\[code, 가리기\(message\)\]/.test(모듈) && /replace\(\/\[0-9\]\{7,\}\/g, '\*\*\*'\)/.test(모듈));
t('새 주문 알림·결제 링크 결제완료 알림·시험 문자 실패 때 부른다', (알림.match(/문자실패알림예약\(\{/g) || []).length === 3);
t('링크결제 문자 실패 때 부른다(갔는지 모를 때는 빼고)', (링크.match(/문자실패알림예약\(\{/g) || []).length === 2 && /if \(id && !모름 && !e\?\.sqlMessage\) 문자실패알림예약/.test(링크));
t('문자·결제 흐름이 기다리지 않는다', /문자실패알림예약 = \(것\) => \{ setImmediate\(/.test(모듈) && !/await 문자실패알림/.test(알림 + 링크));

console.log(`\n통과 ${pass} / 실패 ${fail}`);
process.exit(fail ? 1 : 0);
