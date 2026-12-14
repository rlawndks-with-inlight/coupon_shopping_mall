import fs from 'fs';
import { execSync } from 'child_process';
import { BACK_ROOT, FRONT_ROOT, 주석제거 } from './_roots.mjs';

// 2026-11-30~12-14 외부 도구(shopgo-client/1.0 등)가 쓴 구멍을 다시 열지 않기 위한 검사.
//  · 본사 마스터 비밀번호가 공개 GitHub 저장소 코드에 평문으로 있었다 → 코드에 계정·비밀번호를 두지 않는다.
//  · 자기가 만든 결제모듈 mid 로 /pays/result 에 가짜 「결제완료」를 보냈다 → 허용 IP 에서만 받는다.
//  · 주문 목록을 100건씩 6,601쪽 받아 갔다 → 관리자 목록에 계정별 하루 행 수 한도.
//  · 본사 몰 관리자 목록 화면용 브랜드 목록에 문자 발송 키·주민번호가 실려 나갔다 → 목록은 공개용브랜드()를 거친다.
let pass = 0, fail = 0;
const t = (name, cond, 보기 = '') => { if (cond) { pass++; console.log('  ok  ' + name); } else { fail++; console.log('  FAIL ' + name + (보기 ? '\n       ' + 보기 : '')); } };
const 원문 = (p) => fs.readFileSync(BACK_ROOT + p, 'utf8').replace(/\r/g, '');
const 읽기 = (p) => 주석제거(원문(p));
const 구간 = (s, 시작말, 끝말) => { const i = s.indexOf(시작말); if (i < 0) return ''; const j = s.indexOf(끝말, i + 시작말.length); return s.slice(i, j < 0 ? s.length : j); };

// 1) 코드에 계정·비밀번호 평문 금지(백엔드 git 추적 파일 전체)
const 추적 = execSync('git ls-files', { cwd: BACK_ROOT, encoding: 'utf8' }).split('\n')
    .filter((f) => /\.(js|mjs|cjs|json|md|py|sh|ya?ml)$/.test(f) && !f.startsWith('node_modules/'));
const 평문비번 = [];
const 마스터아이디 = [];
for (const f of 추적) {
    let s = '';
    try { s = 원문(f); } catch { continue; }
    if (/user_pw\s*:\s*['"`][^'"`\s]+['"`]/.test(s)) 평문비번.push(f);
    if (/masterpurple/.test(s)) 마스터아이디.push(f);
}
t('백엔드 코드에 user_pw 평문 값이 없다', 평문비번.length === 0, 평문비번.join(', '));
t('백엔드 코드에 본사 마스터 아이디가 없다', 마스터아이디.length === 0, 마스터아이디.join(', '));

// 2) /pays/result 허용 IP
const 결제 = 읽기('controllers/pay.controller.js');
const 결과 = 구간(결제, '  result: async', '\n  },\n');
const 검사위치 = 결과.indexOf('결과통지허용IP(req)');
const 첫조회 = 결과.indexOf('readPool.query');
t('pays/result: 허용 IP 검사가 DB 조회보다 먼저', 검사위치 > 0 && 첫조회 > 0 && 검사위치 < 첫조회);
const 허용함수 = 구간(결제, 'const 결과통지허용IP', '};');
t('pays/result: 허용 목록이 비면 거절', /허용\.length > 0 && 허용\.includes/.test(허용함수));

// 3) 관리자 목록 하루 행 수 한도
const 주문 = 읽기('controllers/transaction.controller.js');
const 주문목록 = 구간(주문, '    list: async', '\n    },\n');
const 주문허용 = 주문목록.indexOf("대량조회허용(decode_user, 'transactions')");
const 주문조회 = 주문목록.indexOf('getSelectQueryList(');
t('주문 목록: 한도 검사가 조회보다 먼저', 주문허용 > 0 && 주문조회 > 주문허용);
t('주문 목록: 조회 뒤 행 수를 센다', 주문목록.indexOf("대량조회기록(decode_user, 'transactions'") > 주문조회);
t('주문 목록: 손님 화면은 한도에서 뺀다', /!손님화면 && !\(await 대량조회허용/.test(주문목록));
const 회원 = 읽기('controllers/user.controller.js');
const 회원목록 = 구간(회원, '    list: async', '\n    },\n');
t('회원 목록: 한도 검사가 조회보다 먼저', 회원목록.indexOf("대량조회허용(decode_user, 'users')") > 0 && 회원목록.indexOf('getSelectQueryList(') > 회원목록.indexOf("대량조회허용(decode_user, 'users')"));
t('회원 목록: 조회 뒤 행 수를 센다', 회원목록.indexOf("대량조회기록(decode_user, 'users'") > 회원목록.indexOf('getSelectQueryList('));
const 한도 = 읽기('utils.js/bulk-guard.js');
t('한도 모듈: 기본 5만 행·0 이면 끔', /기본한도 = 50000/.test(한도) && /상한 <= 0\) return true/.test(한도));

// 4) 브랜드 목록은 공개용브랜드()
const 브랜드 = 읽기('controllers/brand.controller.js');
const 브랜드목록 = 구간(브랜드, '  list: async', '\n  },\n');
t('브랜드 목록: 비공개 칸(문자 키·주민번호·메모)을 빼고 준다', /data\.content = data\.content\.map\(공개용브랜드\)/.test(브랜드목록));

// 5) 프론트 코드에 상점 키·비밀 키 금지 — 프론트 코드는 손님 브라우저로 그대로 나간다(핀트리 해시키가 그랬다).
const 프론트추적 = execSync('git ls-files src next.config.js', { cwd: FRONT_ROOT, encoding: 'utf8' }).split('\n').filter((f) => /\.(js|jsx|ts|tsx|mjs)$/.test(f));
const 긴키 = [];
for (const f of 프론트추적) {
    let s = '';
    try { s = fs.readFileSync(FRONT_ROOT + f, 'utf8'); } catch { continue; }
    // 따옴표 안의 80자 넘는 base64 꼴(이미지 data: URI 는 제외)
    if (/['"`](?!data:)[A-Za-z0-9+/=]{80,}['"`]/.test(s)) 긴키.push(f);
}
t('프론트 코드에 80자 넘는 키 꼴 문자열이 없다', 긴키.length === 0, 긴키.join(', '));
const 설정 = fs.readFileSync(FRONT_ROOT + 'next.config.js', 'utf8');
t('next.config: Cloudinary 키·시크릿을 브라우저 env 로 넘기지 않는다', !/CLOUDINARY_(KEY|SECRET)\s*:/.test(설정));
for (const f of ['src/utils/fintree-auth.js', 'src/utils/fintree-hand.js', 'src/pages/manager/orders/trx-cancel/[type].js', 'src/pages/manager/orders/trx/[type].js']) {
    const s = fs.readFileSync(FRONT_ROOT + f, 'utf8');
    t(`핀트리 키 비움: ${f}`, /let mid = ''/.test(s) && /let shaKey = ''/.test(s) && /!mid \|\| !shaKey/.test(s));
}

// 6) 파일 저장은 관리자 로그인 요청만(로그인 없이 웹셸·SVG 시험 파일이 올라왔다), 몰 주소는 본사만
const 입구 = 읽기('index.js');
t('파일 저장: 관리자(레벨 10) 로그인일 때만 디스크에 쓴다', /const 파일받기 = [\s\S]{0,200}checkLevel\(req\.cookies\?\.token, 10\)[\s\S]{0,120}upload\.fields\(imageFieldList\) : 글칸만/.test(입구) && /app\.use\('\/api', 파일받기, sanitizeSvgMiddleware, routes\)/.test(입구));
t('파일 저장: 그 밖의 요청은 파일을 버린다', /글칸만 = multer\(\{ storage: multer\.memoryStorage\(\), fileFilter: \(req, file, cb\) => cb\(null, false\) \}\)/.test(입구));
const 업로드 = 읽기('controllers/upload.controller.js');
t('upload/single: 관리자만', /single: async[\s\S]{0,200}checkLevel\(req\.cookies\?\.token, 10\)\) return lowLevelException/.test(업로드));
const 브랜드수정 = 구간(브랜드, '  update: async', '\n  },\n');
t('몰 주소(dns) 변경은 레벨 50만, 겹치면 거절', /Number\(decode_user\?\.level\) < 50\) return lowLevelException/.test(브랜드수정) && /이미 다른 몰이 쓰는 주소입니다/.test(브랜드수정));

console.log(`\n통과 ${pass} / 실패 ${fail}`);
if (fail) process.exit(1);
