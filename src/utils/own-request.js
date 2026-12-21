// 이 요청이 우리 서버로 가는가 — 우리 머리말(X-Shop-Dns 등)은 우리 서버로 가는 요청에만 붙인다(2026-12-21).
//
// 왜: 11/23 네이버 대응 때 X-Shop-Dns 를 axios 기본값(axios.defaults.headers.common)에 넣었더니
//   Cloudinary 같은 **바깥 주소** 요청에도 실렸다. 바깥 서버가 허용하지 않는 머리말이 붙으면 브라우저가
//   요청을 보내기 전에 막는다(CORS 「Failed to fetch」). 그래서 11/23~12/21 모든 몰의 사진 업로드가 막혔는데
//   서버 로그에도 안 남아 한 달 동안 몰랐다.
// 규칙: 기본값에 머리말을 넣지 않는다. 인터셉터에서 이 함수로 우리 서버인지 보고 그때만 붙인다.
//
// config: axios 요청 설정({ url, baseURL }), 지금주소: window.location.href, api주소: HOST_API_KEY(비어 있을 수 있음)
// 주소를 읽지 못하면 false — 모르는 곳엔 붙이지 않는 쪽이 안전하다(붙이지 않아도 쿠키가 있으면 백엔드는 몰을 안다).
export const 우리서버요청인가 = (config, 지금주소, api주소 = '') => {
  try {
    const 지금 = new URL(지금주소);
    const 우리 = new Set([지금.host]);
    if (api주소) { try { 우리.add(new URL(api주소, 지금.href).host); } catch (e) { /* 읽지 못한 api 주소는 빼고 본다 */ } }
    const url = String(config?.url ?? '');
    const 절대주소 = /^([a-z][a-z\d+\-.]*:)?\/\//i.test(url);
    const 대상 = 절대주소 ? url : String(config?.baseURL || 지금.href);
    return 우리.has(new URL(대상, 지금.href).host);
  } catch (e) {
    return false;
  }
};
