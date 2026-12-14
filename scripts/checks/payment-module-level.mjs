import fs from 'fs';
import { BACK_ROOT, FRONT_ROOT, 주석제거 } from './_roots.mjs';

// 결제모듈(PG 키) 관리는 본사 개발자(레벨 50)만 — 2026-12-13 몰 관리자(레벨 40) 계정으로
// 포스몰 주문서에 엉뚱한 「카드결제」 모듈이 추가된 일이 있었다. 화면 메뉴(isDeveloper)와 서버가 같은 기준이어야 한다.
let pass = 0, fail = 0;
const t = (name, cond, 보기 = '') => { if (cond) { pass++; console.log('  ok  ' + name); } else { fail++; console.log('  FAIL ' + name + (보기 ? '\n       ' + 보기 : '')); } };
const 읽기 = (p) => 주석제거(fs.readFileSync(p, 'utf8').replace(/\r/g, ''));

const 컨트롤러 = 읽기(BACK_ROOT + 'controllers/payment_module.controller.js');
const 메서드 = ['list', 'get', 'create', 'update', 'remove'];
for (const m of 메서드) {
    const 시작 = 컨트롤러.indexOf(`    ${m}: async`);
    const 끝 = 메서드.map((x) => 컨트롤러.indexOf(`    ${x}: async`)).filter((i) => i > 시작).sort((a, b) => a - b)[0] ?? 컨트롤러.length;
    const 본문 = 시작 >= 0 ? 컨트롤러.slice(시작, 끝) : '';
    t(`결제모듈 ${m}: 레벨 50 미만이면 막는다`, /decode_user\?\.level < 50\)/.test(본문) && !/level < 40/.test(본문));
}
const 메뉴 = 읽기(FRONT_ROOT + 'src/layouts/manager/nav/config-navigation.js');
t('메뉴: 결제모듈관리는 isDeveloper(레벨 50)일 때만', /isDeveloper\(\) \? \[\{ title: '결제모듈관리'/.test(메뉴));

console.log(`\n통과 ${pass} / 실패 ${fail}`);
if (fail) process.exit(1);
