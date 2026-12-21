import axios from 'axios';
import { getCookie } from './react-cookie';
import { HOST_API_KEY } from 'src/config-global';
import { isDemoHost } from 'src/components/main-site/frameList';
import { 접속몰주소 } from './visit-dns';
import { 우리서버요청인가 } from './own-request';

// 우리 API 요청에 「지금 몰 주소」를 붙인다(X-Shop-Dns). 백엔드는 dns 쿠키가 없을 때만 이 값으로 몰을 정한다
// (utils.js/dns-fallback.js — 쿠키를 안 싣는 네이버 검색 로봇이 몰을 빈 화면으로 보던 문제, 2026-11-23).
// ⚠ axios 기본값(axios.defaults.headers)에 넣지 않는다 — 바깥 주소(Cloudinary 등) 요청에도 실려 브라우저가 CORS 로 막는다.
//   11/23~12/21 모든 몰 사진 업로드가 이렇게 막혔다(own-request.js 주석). 인터셉터로 **우리 서버 요청에만** 붙인다.
//   인터셉터는 axios.create 로 만든 instance 에 옮겨 가지 않으므로 instance 마다 몰주소머리말달기 를 부른다.
// 머리말 값은 ASCII 여야 한다 — 한글 도메인(IDN)은 브라우저가 이미 punycode 로 준다.
const 몰주소 = (() => {
  if (typeof window === 'undefined') return '';
  const v = 접속몰주소(window.location.host).toLowerCase();
  return /^[a-z0-9.-]+$/.test(v) && v.includes('.') ? v : '';
})();
export const 몰주소머리말달기 = (inst) => {
  if (typeof window === 'undefined' || !몰주소) return inst;
  inst.interceptors.request.use((config) => {
    if (우리서버요청인가(config, window.location.href, HOST_API_KEY)) {
      config.headers = config.headers || {};
      config.headers['X-Shop-Dns'] = 몰주소;
    }
    return config;
  });
  return inst;
};
몰주소머리말달기(axios); // import axios from 'axios' 로 바로 부르는 화면들

export const axiosIns = (host, protocol) => {
  let dns_info = {
    // You can add your headers here
    // ================================
    baseURL: (protocol || window.location.protocol) + "//" + (host || window.location.host),
    timeout: 30000,
    headers: {
      "Authorization": `Bearer ${getCookie('o')}`,
      'Accept': 'application/json',
      "Content-Type": "application/json",
    },
    withCredentials: true,
  }
  const axiosIns = 몰주소머리말달기(axios.create(dns_info))

  return axiosIns;
}
export const notiAxiosIns = (host, protocol) => {
  let dns_info = {
    // You can add your headers here
    // ================================
    baseURL: (protocol || window.location.protocol) + "//" + (host || window.location.host),
    timeout: 30000,
    headers: {
      "Authorization": `Bearer ${getCookie('o')}`,
      'Accept': 'application/json',
      "Content-Type": "application/json",
    },
    withCredentials: false
  }

  const axiosIns = 몰주소머리말달기(axios.create(dns_info))

  return axiosIns;
}

const axiosInstance = 몰주소머리말달기(axios.create({ baseURL: HOST_API_KEY }));

axiosInstance.interceptors.response.use(
  (response) => response,
  (error) => Promise.reject((error.response && error.response.data) || 'Something went wrong')
);

// 데모 미리보기(demo-N.* 서브도메인)에서는 쓰기 요청(로그인/가입/주문/리뷰 등)을 차단해
// 실제 브랜드 데이터가 변경되지 않도록 한다. 조회(GET)는 허용.
axiosInstance.interceptors.request.use((config) => {
  const method = (config.method || 'get').toLowerCase();
  if (isDemoHost() && method !== 'get') {
    return Promise.reject(new Error('데모 미리보기에서는 이용할 수 없습니다.'));
  }
  return config;
});

export default axiosInstance;
