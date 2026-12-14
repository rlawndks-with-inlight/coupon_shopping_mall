import fs from 'fs';
import { BACK_ROOT, 주석제거 } from './_roots.mjs';

// 관리자 기능은 국내 IP 에서만(2026-12-14) — 빠지면 해외에서 관리자 계정이 다시 열린다.
// 판정은 nginx(X-Client-KR), 적용은 백엔드 utils.js/kr-guard.js. 설정 파일은 백엔드 ops/kr-ip/.
let pass = 0, fail = 0;
const t = (name, cond, 보기 = '') => { if (cond) { pass++; console.log('  ok  ' + name); } else { fail++; console.log('  FAIL ' + name + (보기 ? '\n       ' + 보기 : '')); } };
const 읽기 = (p) => fs.readFileSync(p, 'utf8').replace(/\r/g, '');

const 입구 = 주석제거(읽기(BACK_ROOT + 'index.js'));
const 가드위치 = 입구.indexOf("app.use('/api', 관리자해외차단)");
const 첫라우트 = 입구.search(/app\.use\('\/api',[^\n]*\broutes\)/);
t('입구: 관리자해외차단이 /api 에 걸려 있다', 가드위치 > 0);
t('입구: 라우트보다 앞', 가드위치 > 0 && 첫라우트 > 0 && 가드위치 < 첫라우트, `가드 ${가드위치} 라우트 ${첫라우트}`);

const 가드 = 주석제거(읽기(BACK_ROOT + 'utils.js/kr-guard.js'));
t('가드: ADMIN_KR_ONLY=1 일 때만 켜짐', /ADMIN_KR_ONLY/.test(가드));
t('가드: 국내 판정은 x-client-kr 이 정확히 1', /\['x-client-kr'\][\s\S]{0,40}=== '1'/.test(가드));
t('가드: 레벨 10 이상 토큰은 해외면 지운다', /delete req\.cookies\.token/.test(가드) && /관리자레벨 = 10/.test(가드));

const 인증 = 주석제거(읽기(BACK_ROOT + 'controllers/auth.controller.js'));
const 본문 = (이름) => { const i = 인증.indexOf(`    ${이름}: async`); const j = 인증.indexOf('\n    },\n', i); return i >= 0 ? 인증.slice(i, j) : ''; };
const 로그인 = 본문('signIn');
t('로그인: 비밀번호 확인 전에 해외 관리자 막음', 로그인.indexOf('해외관리자막힘') > 0 && 로그인.indexOf('해외관리자막힘') < 로그인.indexOf('createHashedPassword(user_pw'));
for (const 이름 of ['findId', 'getSecurityQuestion', 'resetPasswordByAnswer', 'changePassword', 'checkPhoneVerifyCode']) {
    t(`${이름}: 해외 관리자 계정 막음`, 본문(이름).includes('해외관리자막힘'));
}

const 설정 = 읽기(BACK_ROOT + 'ops/kr-ip/kr-client-api.conf');
t('nginx: 몰 화면 서버 판정만 믿는다(13.125.9.31)', /13\.125\.9\.31 1;/.test(설정));

console.log(`\n통과 ${pass} / 실패 ${fail}`);
if (fail) process.exit(1);
