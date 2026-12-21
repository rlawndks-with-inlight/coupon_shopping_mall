// 배포 뒤 브라우저 점검 — 정적 검사(npm test)로는 못 잡는 「브라우저에서만 막히는 것」을 실제 크롬으로 본다.
//
//   node scripts/smoke/browser-smoke.cjs                      (기본: https://forsmall.shopgo.co.kr/)
//   node scripts/smoke/browser-smoke.cjs http://localhost:2200/   (로컬 미리보기)
//
// 왜 만들었나(2026-12-21): 11/23 네이버 대응으로 axios 기본값에 X-Shop-Dns 머리말을 넣었더니
//   Cloudinary 업로드 요청에도 실려 브라우저가 CORS 로 막았다. 서버 로그에도 안 남고 정적 검사도 통과해서
//   한 달 동안 모든 몰의 사진 업로드가 막힌 채 아무도 몰랐다.
//
// 보는 것
//   ① 우리 API 요청(/api/...)에는 X-Shop-Dns 가 붙는다(네이버 대응이 살아 있다)
//   ② 우리 서버가 아닌 곳으로 가는 요청에는 X-Shop-Dns 가 붙지 않는다
//   ③ 배포된 화면 코드(_app 묶음)에 Cloudinary 업로드 설정(주소·클라우드 이름·preset)이 들어 있다
//   ④ 그 설정으로 몰 주소에서 Cloudinary 에 업로드 요청이 닿는다(CORS 통과) — 파일 없이 보내 사진은 생기지 않는다
//   ⑤ 화면 코드 속 axios 로 바깥 주소에 보내도 막히지 않는다(전역 머리말이 새지 않는다) — 이번 버그를 잡는 항목
//
// 안전: 내가 띄운 헤드리스 크롬만 끈다(사용자 크롬은 건드리지 않는다). 쓰기 요청은 없다.
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const 주소 = process.argv[2] || 'https://forsmall.shopgo.co.kr/';
const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome']
    .find((p) => fs.existsSync(p));
if (!CHROME) { console.error('크롬을 찾지 못했습니다.'); process.exit(2); }
const PORT = 9300 + Math.floor(Math.random() * 400);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'smoke-'));
const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', `--user-data-dir=${profile}`, `--remote-debugging-port=${PORT}`, 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const t = (name, cond, 보기 = '') => { if (cond) { pass++; console.log('  ok  ' + name); } else { fail++; console.log('  FAIL ' + name + (보기 ? '\n       ' + 보기 : '')); } };
const 끝 = (code) => { try { chrome.kill(); } catch (e) { /* 이미 꺼짐 */ } setTimeout(() => { try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) { /* 남아도 무해 */ } process.exit(code); }, 800); };

(async () => {
    let 탭;
    for (let i = 0; i < 40 && !탭; i++) { await sleep(250); try { 탭 = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find((x) => x.type === 'page'); } catch (e) { /* 아직 안 뜸 */ } }
    if (!탭) { console.error('크롬에 붙지 못했습니다.'); return 끝(2); }
    const ws = new WebSocket(탭.webSocketDebuggerUrl);
    await new Promise((r) => { ws.onopen = r; });
    let id = 0; const 기다림 = {}; const 요청들 = [];
    ws.onmessage = (m) => {
        const d = JSON.parse(m.data);
        if (d.id && 기다림[d.id]) { 기다림[d.id](d); delete 기다림[d.id]; }
        // 리다이렉트로 넘겨진 요청(redirectResponse 있음)은 뺀다 — 크롬 디버거가 넘겨진 요청의 머리말을 다르게 보여 준다. 코드가 직접 보낸 요청만 본다.
        if (d.method === 'Network.requestWillBeSent' && !d.params.redirectResponse) 요청들.push({ url: d.params.request.url, headers: d.params.request.headers || {} });
    };
    const cmd = (method, params = {}) => new Promise((r) => { const i = ++id; 기다림[i] = r; ws.send(JSON.stringify({ id: i, method, params })); });
    await cmd('Network.enable');
    await cmd('Page.enable');
    await cmd('Page.navigate', { url: 주소 });
    await sleep(8000);

    const 몰호스트 = new URL(주소).host;
    const 머리말 = (r) => Object.keys(r.headers).some((k) => k.toLowerCase() === 'x-shop-dns');
    const http요청 = 요청들.filter((r) => /^https?:/.test(r.url));
    const api요청 = http요청.filter((r) => { const u = new URL(r.url); return u.host === 몰호스트 && u.pathname.startsWith('/api/'); });
    const 바깥 = http요청.filter((r) => new URL(r.url).host !== 몰호스트 && !/(^|\.)shopgo\.co\.kr$/.test(new URL(r.url).host));
    console.log(`${주소} — 요청 ${http요청.length}개(우리 API ${api요청.length}, 바깥 ${바깥.length})`);
    t('① 우리 API 요청에 X-Shop-Dns 가 붙는다', api요청.length > 0 && api요청.every(머리말), `머리말 없는 API: ${api요청.filter((r) => !머리말(r)).map((r) => r.url).slice(0, 3).join(', ')}`);
    t('② 바깥 주소 요청엔 X-Shop-Dns 가 없다', 바깥.every((r) => !머리말(r)), 바깥.filter(머리말).map((r) => r.url).slice(0, 3).join(', '));

    const 검사식 = `(async () => {
        const 묶음 = [...document.querySelectorAll('script[src]')].map((s) => s.src).find((s) => /\\/_app-[^/]+\\.js$/.test(s) || /\\/_app\\.js/.test(s));
        if (!묶음) return { 묶음: null };
        const 글 = await (await fetch(묶음)).text();
        const preset = (글.match(/"upload_preset","([^"]+)"/) || [])[1] || null;
        const 주소 = (글.match(/"(https:\\/\\/api\\.cloudinary\\.com\\/v1_1)"/) || [])[1] || null;
        const 이름 = (글.match(/concat\\("([a-z0-9]+)","\\/image\\/upload"\\)/) || 글.match(/v1_1\\/([a-z0-9]+)\\/image\\/upload/) || [])[1] || null;
        let 업로드 = null;
        if (preset && 주소 && 이름) {
            const f = new FormData(); f.append('upload_preset', preset);   // 파일 없이 — 사진은 생기지 않는다
            try { const r = await fetch(주소 + '/' + 이름 + '/image/upload', { method: 'POST', body: f }); 업로드 = r.status + ' ' + (await r.text()).slice(0, 80); }
            catch (e) { 업로드 = '막힘: ' + e.message; }
        }
        return { 묶음: 묶음.split('/').pop(), preset: !!preset, 주소, 이름, 업로드 };
    })()`;
    const 결과 = (await cmd('Runtime.evaluate', { expression: 검사식, awaitPromise: true, returnByValue: true }))?.result?.result?.value || {};
    t('③ 화면 코드에 Cloudinary 업로드 설정이 들어 있다', 결과.preset && 결과.주소 && 결과.이름, JSON.stringify({ ...결과, 업로드: undefined }));
    t('④ 몰 주소에서 Cloudinary 업로드 요청이 닿는다(파일 없음 → 400 Missing file 이 정상)', /^400 .*Missing required parameter - file/.test(String(결과.업로드)), String(결과.업로드));

    // ⑤ 화면 코드 속 axios 그 자체로 바깥 주소에 보내 본다 — 전역 기본값·인터셉터가 바깥 요청에 무엇을 싣는지까지 본다.
    //    11/23~12/21 버그는 정확히 이것이었다(①~④는 그때도 통과했다). 파일 없이 보내 사진은 생기지 않는다.
    const axios식 = `(async () => {
        const 묶음목록 = Object.keys(self).filter((k) => /^webpackChunk/.test(k));
        if (!묶음목록.length) return { 결과: 'webpack 묶음 없음' };
        let req; self[묶음목록[0]].push([[Math.random()], {}, (r) => { req = r; }]);
        if (!req || !req.m) return { 결과: 'webpack require 못 얻음' };
        // 모듈 캐시(req.c)는 운영 묶음에 없을 수 있다 — axios 본체 소스로 모듈을 찾아 꺼낸다(이미 읽힌 모듈이면 같은 객체가 나온다).
        let ax = null;
        const 후보 = Object.keys(req.m).filter((id) => { const f = String(req.m[id]); return f.includes('isAxiosError') && f.includes('toFormData'); });
        for (const id of 후보) {
            let e; try { e = req(id); } catch (x) { continue; }
            if (!e) continue;
            for (const c of [e, e.default, ...Object.values(e)]) {
                if (c && typeof c === 'function' && c.interceptors && c.defaults && typeof c.create === 'function' && typeof c.post === 'function') { ax = c; break; }
            }
            if (ax) break;
        }
        if (!ax) return { 결과: 'axios 못 찾음(후보 ' + 후보.length + ')' };
        const f = new FormData(); f.append('upload_preset', 'smoke-check');
        try { await ax.post('https://api.cloudinary.com/v1_1/dkbh8wdxa/image/upload', f); return { 결과: '200' }; }
        catch (e) { return { 결과: e && e.response ? '응답 ' + e.response.status : '막힘: ' + (e && e.message) }; }
    })()`;
    const 앱axios = (await cmd('Runtime.evaluate', { expression: axios식, awaitPromise: true, returnByValue: true }))?.result?.result?.value || {};
    t('⑤ 화면 코드의 axios 로 바깥 주소(Cloudinary)에 보내도 브라우저가 막지 않는다', /^응답 4\d\d$/.test(String(앱axios.결과)), String(앱axios.결과));

    ws.close();
    console.log(`\n통과 ${pass} / 실패 ${fail}`);
    끝(fail ? 1 : 0);
})().catch((e) => { console.error(e); 끝(1); });
