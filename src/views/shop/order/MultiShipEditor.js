import { useState } from 'react';
import { Box, Button, Dialog, DialogContent, DialogTitle, IconButton, Paper, Stack, TextField, Typography } from '@mui/material';
import Iconify from 'src/components/iconify/Iconify';
import { useLocales } from 'src/locales';
import { calcOrderTotals, isAddonLine, getOptionLabel, 배송정책, 섬안내문 } from 'src/utils/shop-util';
import { commarNumberWithUnit, sanitizePhoneInput, 이름최대 } from 'src/utils/function';
import { formatLang } from 'src/utils/format';

// 여러 곳으로 배송 — 주문서의 배송지 칸(2026-11-20).
//
// 한 번 결제하고 상품을 최대 10곳에 보낸다. 주문은 배송지마다 따로 만들어진다(서버 pay.controller 여러곳주문).
// 배송비·무료배송 기준·제주 추가비는 **배송지마다** 따로 계산한다(사장님 결정) — 여기 보이는 금액이 곧 청구액이다
// (서버도 배송지마다 같은 함수로 다시 계산한다).
// 「선물하기」라고 부르지 않는다(사장님 11/20) — 선물이 아니어도(거래처·가족에게 보내기) 쓰는 기능이다.
//
// 수량은 「한 곳당 수량」이다(11/28 사장님 결정, 안 2). 위 상품 목록의 수량이 배송지 한 곳에 보내는 몫이고,
//   배송지마다 그만큼 간다 — 결제 수량은 「한 곳당 × 곳 수」(SSG 여러 명에게 선물하기·네이버 스마트스토어·아마존 비즈니스와 같은 생각).
//   예전엔 「나눠보내기 / 묶어보내기」를 먼저 고르게 했는데 이름만으로는 수량이 곱해지는지 나뉘는지 알 수 없었고
//   (「묶어」를 「한 상자로 묶는다」로 읽었다), 1개만 담으면 나눠보내기가 꺼지는 것도 설명해야 했다(11/27).
//   실제 여러 곳 주문 31건 중 29건이 모든 곳에 같은 구성이었다 — 그래서 「곳마다 같게」가 기본이고 곱하기가 늘 「×」로 보인다.
//   다르게 보낼 곳만 그 배송지에서 「이 곳만 수량 다르게」를 연다(곳.수량 = {줄번호: 개수}, 없으면 한 곳당 수량을 따른다).
//   서버는 원래 배송지마다 「상품과 수량」만 받아 따로 계산한다(pay.controller 여러곳주문) — 바뀐 것은 화면뿐이다.
// 다 쓴 배송지는 한 줄로 접는다 — 10곳이어도 화면이 길어지지 않게. 회원은 주소록에서 고른다.
// 접는 것은 손님이 「입력 완료」나 「배송지 추가」를 눌렀을 때뿐이다(11/23 포스몰 지적). 필수칸이 차는 순간 접었더니
// 배송지 2 에서 주소를 고르자마자 상세주소·배송 요청사항을 쓰기도 전에 접혀 버렸다.
// 켤 때 한 곳 배송 칸에서 옮겨 온 1번도 접지 않는다 — 상세주소 없이 접혀 「다 쓴 것」처럼 보였다.
// 접었는지는 배송지 안(접음)에 둔다 — 새로고침·결제 실패 뒤 되살릴 때(orderDraft) 손님이 접은 그대로 돌아온다.

export const 최대곳 = 10;
const 빈곳 = () => ({ 키: Math.random().toString(36).slice(2), receiver: '', addr_phone: '', zonecode: '', addr: '', detail_addr: '', delivery_memo: '', 수량: null });

// 한 곳당 수량표 — 「이 곳만 수량 다르게」를 열 때 이것에서 시작한다
export const 담은수량표 = (products) => Object.fromEntries((products ?? []).map((p, i) => [i, Number(p?.order_count) || 0]));
// 이 배송지만 수량을 따로 정했나(아니면 위 상품 목록의 한 곳당 수량을 따른다)
export const 따로정함 = (곳) => !!곳?.수량 && typeof 곳.수량 === 'object';
// 처음 켰을 때: 지금 배송지(있으면)를 1번에 두고 2번을 연다. 두 곳 모두 한 곳당 수량을 따른다.
export const 처음곳들 = (payData) => {
  const 첫 = { ...빈곳(), receiver: payData?.receiver || '', addr_phone: payData?.addr_phone || '', zonecode: payData?.zonecode || '',
    addr: payData?.addr || '', detail_addr: payData?.detail_addr || '', delivery_memo: payData?.delivery_memo || '' };
  return [첫, 빈곳()];
};

// 배송지 한 곳의 주문 줄 — 따로 정했으면 그 수량, 아니면 한 곳당 수량(0 인 줄은 뺀다)
export const 곳의줄 = (곳, products) => (products ?? [])
  .map((p, i) => ({ ...p, order_count: 따로정함(곳) ? Number(곳.수량[i]) || 0 : Number(p?.order_count) || 0 }))
  .filter((p) => p.order_count > 0);
// 모든 배송지를 합친 주문 줄 — 오른쪽 요약·결제 금액이 이 수량을 센다(결제 수량 = 배송지별 수량의 합)
export const 합친줄 = (곳들, products) => (products ?? [])
  .map((p, i) => ({ ...p, order_count: (곳들 ?? []).reduce((s, 곳) => s + (따로정함(곳) ? Number(곳.수량[i]) || 0 : Number(p?.order_count) || 0), 0) }));
// 수량 요약 — 한 곳당 개수·곳 수·모두 합친 개수·수량을 따로 정한 곳 수(위 상품 목록 아래·배송지 칸 아래 한 줄이 쓴다)
export const 수량요약 = (곳들, products) => ({
  한곳: (products ?? []).reduce((s, p) => s + (Number(p?.order_count) || 0), 0),
  곳수: (곳들 ?? []).length,
  모두: 합친줄(곳들, products).reduce((s, p) => s + p.order_count, 0),
  따로: (곳들 ?? []).filter(따로정함).length,
});

// 배송지마다 금액 — calcOrderTotals 를 배송지 주소로(무료배송·제주 추가비 모두 배송지별)
export const 곳별금액 = (곳들, products) => (곳들 ?? []).map((곳) => calcOrderTotals(곳의줄(곳, products), 0, { ...곳, country_code: 'KR' }));

// 배송지 칸을 다 썼나(받는 분·연락처·주소) — 「입력 완료」 단추를 보일지. 접는 것은 손님이 정한다(곳.접음)
export const 곳완성 = (곳, isValidPhone) => !!String(곳?.receiver ?? '').trim() && isValidPhone(곳?.addr_phone)
  && !!String(곳?.addr ?? '').trim() && !!String(곳?.zonecode ?? '').trim();

// 결제 전 검사. 문제가 있으면 [손님에게 보일 문장(번역 키), 값, 자리]를, 없으면 null.
//   자리 — 주문서가 그곳으로 화면을 옮기고 펼친다(11/23: 결제수단을 누르면 맨 아래에 토스트만 떠서
//   위쪽 어느 배송지가 문제인지 찾아 올라가야 했다). { 곳: k, 칸: 'receiver'|'addr_phone'|'addr'|'items' }
export const 여러곳검사 = (곳들, products, isValidPhone) => {
  if (!Array.isArray(곳들) || 곳들.length < 2) return ['배송지를 2곳 이상 입력해 주세요.', undefined, null];
  if (곳들.length > 최대곳) return ['배송지는 최대 {{n}}곳까지 입력할 수 있습니다.', { n: 최대곳 }, null];
  for (let k = 0; k < 곳들.length; k++) {
    const 곳 = 곳들[k];
    if (!String(곳.receiver ?? '').trim()) return ['{{n}}번째 배송지의 받는 분을 입력해 주세요.', { n: k + 1 }, { 곳: k, 칸: 'receiver' }];
    if (!isValidPhone(곳.addr_phone)) return ['{{n}}번째 배송지의 연락처를 정확히 입력해 주세요.', { n: k + 1 }, { 곳: k, 칸: 'addr_phone' }];
    if (!String(곳.addr ?? '').trim() || !String(곳.zonecode ?? '').trim()) return ['{{n}}번째 배송지의 주소를 입력해 주세요.', { n: k + 1 }, { 곳: k, 칸: 'addr' }];
    const 줄 = 곳의줄(곳, products);
    if (!줄.length) return ['{{n}}번째 배송지에 보낼 상품을 담아 주세요.', { n: k + 1 }, { 곳: k, 칸: 'items' }];
    // 추가상품은 본상품 없이 못 산다 — 배송지마다 같은 규칙(서버도 배송지마다 본다)
    if (줄.some((p) => isAddonLine(p) && !줄.some((m) => !isAddonLine(m) && m?.id == p?.id))) {
      return ['{{n}}번째 배송지: 추가상품은 본상품과 같은 곳으로 보내 주세요.', { n: k + 1 }, { 곳: k, 칸: 'items' }];
    }
  }
  return null;
};

// 「·」로 이은 글 조각들 — 줄은 조각 사이에서만 바뀐다(「결제금액 / 35,000원」처럼 이름과 값이 갈라지지 않게).
//   조각이 [이음, 글] 이면 「·」 대신 그 이음을 쓴다. 빈 조각은 건너뛴다.
const 조각줄 = (조각들) => 조각들.filter(Boolean).map((조각, j) => {
  const [이음, 글] = Array.isArray(조각) ? 조각 : [' · ', 조각];
  return <span key={j}>{j > 0 && 이음}<Box component="span" sx={{ whiteSpace: 'nowrap' }}>{글}</Box></span>;
});

// 「이 곳만 수량 다르게」의 수량 정하기 — 그 곳 숫자만 바뀐다. 숫자 칸에 바로 적어도 같다.
export const 곳수량최대 = 999;
export const 곳수량정하기 = (곳들, k, i, v) => {
  const n = Math.max(0, Math.min(곳수량최대, Number(String(v).replace(/[^0-9]/g, '')) || 0));
  return (곳들 ?? []).map((곳, j) => (j === k ? { ...곳, 수량: { ...(곳?.수량 ?? {}), [i]: n } } : 곳));
};
// 「이 곳만 수량 다르게」 열기(한 곳당 수량에서 시작) / 닫기(다시 한 곳당 수량을 따른다)
export const 따로정하기 = (곳들, products, k, 켬) => (곳들 ?? []).map((곳, j) => (j === k ? { ...곳, 수량: 켬 ? 담은수량표(products) : null } : 곳));

// 줄 이름 — 상품명 · 고른 옵션. 추가상품 표시는 화면 언어로(t = translate).
//   상품명도 화면 언어로(장바구니 CheckoutCartProduct 와 같은 formatLang, 2026-11-22) — 외국어 화면에서 이 칸만 한국어였다.
const 줄이름 = (p, t = (x) => x, lang) => {
  const 옵션 = (p?.groups ?? []).flatMap((g) => (g?.options ?? []).map(getOptionLabel)).filter(Boolean).join(' / ');
  return `${formatLang(p, 'product_name', lang) ?? p?.product_name ?? ''}${isAddonLine(p) ? ` (${t('추가상품')})` : ''}${옵션 ? ` · ${옵션}` : ''}`;
};

export default function MultiShipEditor({ products, 곳들, set곳들, on우편번호, isValidPhone, addressList = [] }) {
  const { translate, currentLang } = useLocales();
  const 원 = (v) => commarNumberWithUnit(v, currentLang?.value);
  const 금액 = 곳별금액(곳들, products);
  const [주소록대상, set주소록대상] = useState(null);
  const 고치기 = (k, 바꿀) => set곳들(곳들.map((곳, i) => (i === k ? { ...곳, ...바꿀 } : 곳)));
  // 접기·펴기는 손님이 누를 때만(「입력 완료」·「수정」·「배송지 추가」). 칸이 다 찼다고 저절로 접지 않는다.
  const 접기 = (k) => 고치기(k, { 접음: true });
  const 펴기 = (k) => 고치기(k, { 접음: false });
  const 수량바꾸기 = (k, i, v) => set곳들(곳수량정하기(곳들, k, i, v));
  const 따로 = (k, 켬) => set곳들(따로정하기(곳들, products, k, 켬));
  const 지우기 = (k) => set곳들(곳들.filter((_, j) => j !== k));
  // 모두 합친 개수·금액 — 배송지 칸 아래 한 줄로(오른쪽 요약과 같은 값)
  const 요약 = 수량요약(곳들, products);
  const 총금액 = 금액.reduce((s, t) => s + (Number(t?.amount) || 0), 0);
  // 아무 곳도 따로 정하지 않았으면 「5개씩 × 2곳 = 상품 10개」로 곱하기를 그대로 보인다
  const 합계글 = 요약.따로 === 0
    ? translate('{{each}}개씩 × {{n}}곳 = 상품 {{count}}개 · 결제금액 {{amount}}', { each: 요약.한곳, n: 요약.곳수, count: 요약.모두, amount: 원(총금액) })
    : translate('모두 합쳐 상품 {{count}}개 · 배송지 {{n}}곳 · 결제금액 {{amount}}', { count: 요약.모두, n: 요약.곳수, amount: 원(총금액) });
  // 배송비 규칙을 이 몰의 실제 금액으로 적는다
  const 정책 = 배송정책();
  const 배송비글 = !정책.active
    ? translate('배송비는 배송지마다 따로 계산됩니다.')
    : 정책.freeMin > 0
      ? translate('배송비는 배송지마다 {{fee}}이고, 한 곳에 {{min}} 이상 보내면 그 곳은 무료입니다.', { fee: 원(정책.base), min: 원(정책.freeMin) })
      : translate('배송비는 배송지마다 {{fee}}입니다.', { fee: 원(정책.base) });
  const 섬글 = 섬안내문(currentLang?.value);
  const 국내주소록 = (addressList ?? []).filter((a) => !a?.country_code || String(a.country_code).toUpperCase() === 'KR');

  return (
    <Stack spacing={2}>
      <Box>
        <Typography variant="body2" sx={{ wordBreak: 'keep-all' }}>
          {translate('위 상품 목록의 한 곳당 수량만큼 배송지마다 보냅니다. 수량을 다르게 보낼 곳은 그 배송지에서 「이 곳만 수량 다르게」를 누르세요.')}
        </Typography>
        <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mt: 0.5, wordBreak: 'keep-all' }}>
          {배송비글}{섬글 ? ` ${섬글}` : ''}
        </Typography>
      </Box>

      {곳들.map((곳, k) => {
        const 줄 = 곳의줄(곳, products);
        const 개수 = 줄.reduce((s, p) => s + p.order_count, 0);
        // 배송지 소계 — 조각마다 묶어 좁은 화면에서도 「35,000 / 원」처럼 값이 갈라지지 않게 한다
        const 소계조각 = [
          translate('상품 {{n}}개', { n: 개수 }),
          금액[k].delivery > 0 ? `${translate('배송비')} ${원(금액[k].delivery)}` : translate('배송비 무료'),
          Number(금액[k].island?.fee) > 0 ? [' + ', `${translate(금액[k].island.region === 'jeju' ? '제주 추가배송비' : '도서산간 추가배송비')} ${원(금액[k].island.fee)}`] : null,
          `${translate('결제금액')} ${원(금액[k].amount)}`,
        ];
        const 막힘 = 금액[k].island?.blocked;
        // 손님이 접은 배송지는 한 줄로 보인다(그사이 칸이 비면 다시 편다)
        if (곳.접음 && 곳완성(곳, isValidPhone)) {
          return (
            <Paper key={곳.키} id={`multi-dest-${k}`} variant="outlined" sx={{ p: 1.5, scrollMarginTop: 160, ...(막힘 || !개수 ? { borderColor: 'error.main' } : {}) }}>
              <Stack direction="row" alignItems="center" spacing={1}>
                <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                  <Typography variant="subtitle2" sx={{ wordBreak: 'keep-all' }}>{k + 1}. {곳.receiver} <Box component="span" sx={{ color: 'text.secondary', fontWeight: 400 }}>{곳.addr_phone}</Box></Typography>
                  <Typography variant="body2" sx={{ color: 'text.secondary', wordBreak: 'keep-all' }}>{곳.addr} {곳.detail_addr}</Typography>
                  <Typography variant="caption" sx={{ color: 막힘 || !개수 ? 'error.main' : 'text.secondary' }}>
                    {막힘 ? translate('이 지역으로는 배송하지 않습니다.')
                      : 조각줄(소계조각)}
                  </Typography>
                </Box>
                <Button size="small" onClick={() => 펴기(k)}>{translate('수정')}</Button>
                {곳들.length > 2 && (
                  <IconButton size="small" aria-label={translate('이 배송지 삭제')} onClick={() => 지우기(k)}>
                    <Iconify icon="eva:trash-2-outline" />
                  </IconButton>
                )}
              </Stack>
            </Paper>
          );
        }
        return (
          <Paper key={곳.키} id={`multi-dest-${k}`} variant="outlined" sx={{ p: 2, borderColor: 'primary.main', scrollMarginTop: 160 }}>
            <Stack spacing={1.5}>
              <Stack direction="row" alignItems="center" justifyContent="space-between">
                <Typography variant="subtitle2">{translate('배송지 {{n}}', { n: k + 1 })}</Typography>
                <Stack direction="row" spacing={0.5} alignItems="center">
                  {국내주소록.length > 0 && (
                    <Button size="small" variant="soft" startIcon={<Iconify icon="eva:list-fill" />} onClick={() => set주소록대상(k)}>{translate('주소록에서 선택')}</Button>
                  )}
                  {곳들.length > 2 && (
                    <IconButton size="small" aria-label={translate('이 배송지 삭제')} onClick={() => 지우기(k)}>
                      <Iconify icon="eva:trash-2-outline" />
                    </IconButton>
                  )}
                </Stack>
              </Stack>
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
                <TextField fullWidth size="small" id={`multi-receiver-${k}`} label={translate('받는 사람')} value={곳.receiver} inputProps={{ maxLength: 이름최대 }}
                  onChange={(e) => 고치기(k, { receiver: e.target.value })} />
                <TextField fullWidth size="small" id={`multi-addr_phone-${k}`} label={translate('연락처')} value={곳.addr_phone} inputMode="tel" placeholder="010-1234-5678"
                  error={!!곳.addr_phone && !isValidPhone(곳.addr_phone)}
                  onChange={(e) => 고치기(k, { addr_phone: sanitizePhoneInput(e.target.value) })} />
              </Stack>
              <Stack direction="row" spacing={1} alignItems="flex-start">
                <TextField size="small" label={translate('우편번호')} value={곳.zonecode} InputProps={{ readOnly: true }} sx={{ width: 140 }} />
                <Button id={`multi-addr-${k}`} variant="outlined" sx={{ height: 40 }} onClick={() => on우편번호(k)}>{translate('우편번호 검색')}</Button>
              </Stack>
              <TextField fullWidth size="small" label={translate('주소')} value={곳.addr} InputProps={{ readOnly: true }} placeholder={translate('우편번호 검색으로 입력')} />
              {/* id — 우편번호 검색이 끝나면 주문서가 이 칸으로 커서를 옮긴다(OrderSheet onCompletePost) */}
              <TextField fullWidth size="small" id={`multi-detail-addr-${k}`} label={translate('상세주소')} value={곳.detail_addr}
                onChange={(e) => 고치기(k, { detail_addr: e.target.value })} />
              <TextField fullWidth size="small" label={translate('배송 요청사항 (선택)')} value={곳.delivery_memo} inputProps={{ maxLength: 200 }}
                onChange={(e) => 고치기(k, { delivery_memo: e.target.value })} />
              {/* 이 곳에 보낼 상품 — 보통은 한 곳당 수량을 따른다(한 줄). 다르게 보낼 곳만 수량 칸을 연다 */}
              {!따로정함(곳) ? (
                <Stack id={`multi-items-${k}`} direction="row" alignItems="center" spacing={1} flexWrap="wrap"
                  sx={{ borderTop: '1px dashed', borderColor: 'divider', pt: 1.25, rowGap: 0.5 }}>
                  <Typography variant="body2" sx={{ flexGrow: 1, color: 'text.secondary', wordBreak: 'keep-all' }}>
                    {translate('한 곳당 수량대로 보냅니다 (상품 {{n}}개)', { n: 개수 })}
                  </Typography>
                  <Button size="small" variant="outlined" onClick={() => 따로(k, true)}>{translate('이 곳만 수량 다르게')}</Button>
                </Stack>
              ) : (
                <Box id={`multi-items-${k}`} sx={{ borderTop: '1px dashed', borderColor: 'divider', pt: 1.25 }}>
                  <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1}>
                    <Typography variant="caption" sx={{ color: 'text.secondary' }}>{translate('이 곳에 보낼 상품')}</Typography>
                    <Button size="small" onClick={() => 따로(k, false)}>{translate('한 곳당 수량으로 되돌리기')}</Button>
                  </Stack>
                  <Stack spacing={0.75} sx={{ mt: 0.5 }}>
                    {products.map((p, i) => {
                      const 지금 = Number(곳.수량?.[i]) || 0;
                      return (
                        <Stack key={i} direction="row" alignItems="center" spacing={0.5} sx={{ ...(isAddonLine(p) ? { pl: 1.5 } : {}) }}>
                          <Typography variant="body2" sx={{ flexGrow: 1, minWidth: 0, wordBreak: 'keep-all', color: 지금 ? 'text.primary' : 'text.secondary' }}>{줄이름(p, translate, currentLang)}</Typography>
                          <IconButton size="small" disabled={지금 <= 0} onClick={() => 수량바꾸기(k, i, 지금 - 1)} aria-label={translate('빼기')}><Iconify icon="eva:minus-fill" /></IconButton>
                          {/* 숫자를 바로 칠 수 있다 — 30개를 +로 서른 번 누르게 하지 않는다 */}
                          <TextField size="small" value={지금} onChange={(e) => 수량바꾸기(k, i, e.target.value)}
                            inputProps={{ inputMode: 'numeric', 'aria-label': translate('수량'), style: { textAlign: 'center', padding: '4px 0', width: 44 } }} />
                          <IconButton size="small" disabled={지금 >= 곳수량최대} onClick={() => 수량바꾸기(k, i, 지금 + 1)} aria-label={translate('더하기')}><Iconify icon="eva:plus-fill" /></IconButton>
                        </Stack>
                      );
                    })}
                  </Stack>
                  {!개수 && (
                    <Typography variant="caption" sx={{ color: 'error.main', display: 'block', mt: 0.75 }}>{translate('이 배송지에 보낼 상품의 수량을 정해 주세요.')}</Typography>
                  )}
                </Box>
              )}
              {막힘 ? (
                <Typography variant="caption" sx={{ color: 'error.main' }}>
                  {translate(금액[k].island.region === 'jeju' ? '이 쇼핑몰은 제주 지역으로 배송하지 않습니다. 다른 주소를 선택해 주세요.' : '이 쇼핑몰은 도서산간 지역으로 배송하지 않습니다. 다른 주소를 선택해 주세요.')}
                </Typography>
              ) : 줄.length > 0 && (
                <Typography variant="caption" sx={{ color: 'text.secondary', textAlign: 'right' }}>
                  {조각줄(소계조각)}
                </Typography>
              )}
              {곳완성(곳, isValidPhone) && (
                <Button size="small" variant="outlined" sx={{ alignSelf: 'flex-end' }} onClick={() => 접기(k)}>{translate('입력 완료')}</Button>
              )}
            </Stack>
          </Paper>
        );
      })}
      {/* 모두 합친 개수·금액 — 배송지를 더하거나 수량을 바꾸면 바로 바뀐다(무엇을 결제하게 되는지 여기서 보이게)
          조각마다 묶어 「결제금액 / 70,000원」처럼 이름과 값이 갈라지지 않게 하고, 폰에서는 결제금액을 둘째 줄로 내린다
          (그냥 줄바꿈되면 첫 줄 끝에 「·」가 매달린다) */}
      <Typography variant="subtitle2" sx={{ textAlign: 'right', wordBreak: 'keep-all' }}>
        {합계글.split(' · ').map((조각, j, 모두) => {
            const 끝 = j > 0 && j === 모두.length - 1;
            return (
              <span key={j}>
                {j > 0 && <Box component="span" sx={끝 ? { display: { xs: 'none', sm: 'inline' } } : undefined}>{' · '}</Box>}
                <Box component="span" sx={{ whiteSpace: 'nowrap', ...(끝 ? { display: { xs: 'block', sm: 'inline' } } : {}) }}>{조각}</Box>
              </span>
            );
          })}
      </Typography>
      {곳들.length < 최대곳 && (
        <Button variant="soft" startIcon={<Iconify icon="eva:plus-fill" />} sx={{ alignSelf: 'flex-start' }}
          onClick={() => {
            // 새 배송지로 넘어가면 다 쓴 배송지는 접는다(덜 쓴 곳은 펼친 채로 둔다) — 한 번에 바꾼다(두 번 부르면 앞의 것이 덮인다)
            // 새 배송지는 한 곳당 수량을 따른다
            set곳들([...곳들.map((곳) => (곳완성(곳, isValidPhone) ? { ...곳, 접음: true } : 곳)), 빈곳()]);
          }}>
          {translate('배송지 추가 ({{n}}/{{max}})', { n: 곳들.length, max: 최대곳 })}
        </Button>
      )}

      {/* 회원 주소록에서 고르기 — 10곳을 다 타이핑하게 하지 않는다 */}
      <Dialog open={주소록대상 !== null} onClose={() => set주소록대상(null)} maxWidth="xs" fullWidth>
        <DialogTitle>{translate('주소록에서 선택')}</DialogTitle>
        <DialogContent>
          <Stack spacing={1}>
            {국내주소록.map((a, i) => (
              <Paper key={a?.id ?? i} variant="outlined" sx={{ p: 1.5, cursor: 'pointer' }}
                onClick={() => {
                  고치기(주소록대상, { receiver: a?.receiver || '', addr_phone: a?.phone || '', zonecode: a?.zonecode || '', addr: a?.addr || '', detail_addr: a?.detail_addr || '' });
                  set주소록대상(null);
                }}>
                <Typography variant="subtitle2">{a?.receiver || a?.addr}</Typography>
                <Typography variant="body2" sx={{ color: 'text.secondary', wordBreak: 'keep-all' }}>{a?.addr} {a?.detail_addr}</Typography>
                {a?.phone && <Typography variant="body2" sx={{ color: 'text.secondary' }}>{a.phone}</Typography>}
              </Paper>
            ))}
          </Stack>
        </DialogContent>
      </Dialog>
    </Stack>
  );
}

// 「빈곳」을 OrderSheet 가 쓸 일은 없지만 검사에서 모양을 확인하려고 내보낸다
export { 빈곳 };
