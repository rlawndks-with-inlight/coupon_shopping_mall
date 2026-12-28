import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert, Box, Button, Card, Chip, Container, Dialog, DialogActions, DialogContent, DialogTitle, Grid, InputAdornment, MenuItem,
  Pagination, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, ToggleButton, ToggleButtonGroup, Typography,
} from '@mui/material';
import { Icon } from '@iconify/react';
import { QRCodeCanvas } from 'qrcode.react';
import axios from 'axios';
import toast from 'react-hot-toast';
import ManagerLayout from 'src/layouts/manager/ManagerLayout';
import { useSettingsContext } from 'src/components/settings';
import { 링크결제몰인가, 링크문자몰인가, 링크메일몰인가, 문자번호인가, 메일주소인가 } from 'src/utils/pay-link';

// 결제 링크 보내기(2026-12-28 사장님) — 손님이 쇼핑몰에서 주문하지 않아도 가맹점이 금액을 적어 결제 링크를 만든다.
//   보내는 방법은 셋 중 하나를 고른다: 문자 · 메일 · 링크만 띄우기(복사·QR).
//   전화·카카오톡 주문, 미수금, 예약금, 추가 금액처럼 상품·배송지가 없는 결제다. 그래서 주문 목록(발송할 주문)과 섞지 않고 여기서만 본다.
//   링크 주소는 만들 때 한 번만 온다(포스페이가 다시 주지 않고, 우리도 저장하지 않는다 — 가진 사람은 누구나 결제할 수 있다).
//   → 다시 보내기는 늘 「앞 링크를 닫고 새 링크」다. 링크 두 개가 살아 있으면 두 번 결제될 수 있다.
//   서버: controllers/pay_link.controller.js. 보낼 때 요청번호(req_key)를 붙인다 — 답을 못 받고 다시 눌러도 링크는 하나만 생긴다.

const 기한들 = [[30, '30분'], [60, '1시간'], [180, '3시간'], [1440, '하루'], [4320, '3일'], [10080, '7일']];
const 금액최대 = 1000000000;   // 포스페이 문서의 링크 한 건 상한
const 쪽크기 = 10;
const 상태칩 = {
  waiting: ['결제 대기', 'warning'], opened: ['손님이 열어 봄', 'info'], checking: ['결제 확인 중', 'info'], paid: ['결제완료', 'success'],
  partial: ['일부 환불', 'secondary'], refunded: ['환불완료', 'default'], failed: ['결제 실패', 'error'], expired: ['기한 지남', 'default'], closed: ['닫음', 'default'],
};
const 거르기들 = [['all', '전체'], ['open', '결제 대기'], ['paid', '결제완료'], ['ended', '기한 지남·닫음'], ['refund', '환불']];
const 열림 = (s) => ['waiting', 'opened'].includes(s);
const 환불됨 = (s) => ['paid', 'partial'].includes(s);

const 숫자만 = (v) => String(v ?? '').replace(/[^0-9]/g, '');
const 원 = (n) => `${Math.round(Number(n) || 0).toLocaleString('ko-KR')}원`;
const 금액칸 = (v) => { const n = 숫자만(v).replace(/^0+/, '').slice(0, 10); return n ? Number(n).toLocaleString('ko-KR') : ''; };
const 번호보기 = (n) => {
  const d = 숫자만(n).slice(0, 11);
  if (d.length === 11) return `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`;
  return d;
};
// 올해 것은 「12.28 17:09」, 지난해 것은 연도까지
const 시각 = (v) => {
  const s = String(v ?? '').replace('T', ' ');
  const 날 = s.slice(5, 16).replace('-', '.');
  return s.slice(0, 4) === String(new Date().getFullYear()) ? 날 : `${s.slice(0, 4)}.${날}`;
};
const 기한글 = (분) => {
  const d = new Date(Date.now() + 분 * 60000);
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}까지`;
};
const 오류글 = (e, 기본) => e?.response?.data?.message || 기본;
// 서버가 「안 했다」고 답한 것인가(-100). 아니면 답을 못 받은 것이라 처리됐을 수도 있다.
const 안됐음 = (e) => Number(e?.response?.data?.result) === -100;
const 새요청번호 = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
const 못받음 = '답을 받지 못했습니다. 아래 목록에 있는지 먼저 확인해 주세요.';
// 보내는 방법. 연락처 칸·단추 글·확인 글이 모두 여기서 나온다
const 방법 = {
  sms: { 이름: '문자', 아이콘: 'mdi:message-text-outline', 칸: 'phone', 단추: '문자 보내기', 받는곳: '받을 번호' },
  mail: { 이름: '메일', 아이콘: 'mdi:email-outline', 칸: 'email', 단추: '메일 보내기', 받는곳: '받을 메일' },
  link: { 이름: '링크만 띄우기', 아이콘: 'mdi:link-variant', 단추: '링크 만들기' },
};
const 연락처오류 = (by, v) => (by === 'sms' && !문자번호인가(v.phone) ? '휴대폰 번호를 정확히 입력해 주세요.'
  : by === 'mail' && !메일주소인가(v.email.trim()) ? '메일 주소를 정확히 입력해 주세요.' : '');
// 고른 방법의 연락처만 서버로 보낸다
const 보낼연락처 = (by, v) => ({ by, phone: by === 'sms' ? 숫자만(v.phone) : '', email: by === 'mail' ? v.email.trim() : '' });
const 메일글 = { failed: '메일을 보내지 못함', off: '메일을 보내지 못함', bad_mail: '메일을 보내지 못함', unknown: '메일이 갔는지 모름' };
const 문자글 = { failed: '문자를 보내지 못함', limited: '문자를 보내지 못함', off: '문자를 보내지 못함', unknown: '문자가 갔는지 모름' };
// 서버 utils.js/payments/link-sms.js 링크문자글 · link-mail.js 링크메일 과 같은 꼴
const 끝말 = (무엇, 문의) => [`주문하거나 결제를 부탁받은 적이 없으면 이 ${무엇} 무시해 주세요.`, ...(문의 ? [`문의: ${문의}`] : [])];
const 문자미리보기 = ({ 몰, 줄, 문의 }) => [
  `${몰}에서 보내는 결제 링크입니다.`, '', ...줄.map(([k, v]) => `${k}: ${v}`), '',
  '아래 주소를 눌러 결제해 주세요.', 'https://pay.forspay.net/l/…', '', ...끝말('문자를', 문의),
].join('\n');

const 메모최대 = 1000;   // 서버와 같다
const 메모설명 = '가맹점만 봅니다. 배송지나 요청 사항을 적어 두세요. 손님에게는 보내지 않습니다.';
const 빈칸 = { amount: '', item_name: '', buyer_name: '', phone: '', email: '', memo: '', minutes: 1440 };

const PayLinks = () => {
  const { themeDnsData } = useSettingsContext();
  const 쓸수있음 = 링크결제몰인가(themeDnsData);
  const [폼, set폼] = useState(빈칸);
  const 방법들 = [...(링크문자몰인가(themeDnsData) ? ['sms'] : []), ...(링크메일몰인가(themeDnsData) ? ['mail'] : []), 'link'];
  const [고른방법, set고른방법] = useState(null);   // 고르기 전에는 첫 번째. 보낸 뒤에도 그대로 둔다(같은 방법으로 이어 보내기 쉽게)
  const by = 방법들.includes(고른방법) ? 고른방법 : 방법들[0];
  const [오류, set오류] = useState({});
  const [확인창, set확인창] = useState(false);
  const [처리중, set처리중] = useState(false);
  const [결과, set결과] = useState(null);           // 방금 만든 링크 { url, sms, mail, phone, email, amount, item_name }
  const [거르기, set거르기] = useState('all');
  const [목록, set목록] = useState(null);           // { content, total, counts, month }
  const [page, setPage] = useState(1);
  const [다시, set다시] = useState(null);           // 다시 보내기 { row, by, phone, email, minutes }
  const [닫기, set닫기] = useState(null);
  const [환불, set환불] = useState(null);           // { row, amount, reason }
  const [메모, set메모] = useState(null);           // 고치는 메모 { row, 글 }
  const [내역, set내역] = useState(null);           // 환불 내역을 볼 줄
  const 요청번호 = useRef('');                      // 보내기·다시 보내기가 확실히 끝날 때까지 같은 번호를 쓴다
  const 조회번호 = useRef(0);

  const 바꾸기 = (k, v) => { set폼((p) => ({ ...p, [k]: v })); set오류((p) => ({ ...p, [k]: '' })); };

  const load = useCallback(async () => {
    const 이번 = ++조회번호.current;
    try {
      const { data: res } = await axios.get('/api/pay-links', { params: { page, page_size: 쪽크기, status: 거르기 } });
      if (이번 === 조회번호.current) set목록(res.data);
    } catch (e) {
      if (이번 === 조회번호.current) set목록((v) => v ?? { content: [], total: 0, 오류: 오류글(e, '목록을 불러오지 못했습니다. 화면을 새로고침해 주세요.') });
    }
  }, [page, 거르기]);
  useEffect(() => { if (쓸수있음) load(); }, [쓸수있음, load]);

  // 결제를 기다리는 링크가 보이는 동안만 다시 읽는다(화면을 보고 있을 때만)
  const 기다림 = (목록?.content || []).some((r) => 열림(r.status) || r.status === 'checking');
  useEffect(() => {
    if (!기다림) return undefined;
    const t = setInterval(() => { if (document.visibilityState === 'visible') load(); }, 10000);
    return () => clearInterval(t);
  }, [기다림, load]);

  const 금액 = Number(숫자만(폼.amount)) || 0;
  const 몰 = themeDnsData?.name || '쇼핑몰';
  const 기한이름 = (m) => 기한들.find(([v]) => v === m)?.[1] ?? '';
  const 미리줄 = [['상품', 폼.item_name.trim() || '(결제 내용)'], ['금액', 금액 ? 원(금액) : '(금액)'], ['결제 기한', 기한글(폼.minutes)]];
  const 문의 = themeDnsData?.phone_num;

  const 확인하기 = () => {
    const 새오류 = {
      amount: !금액 ? '금액을 입력해 주세요.' : 금액 > 금액최대 ? '한 번에 10억 원까지 보낼 수 있습니다.' : '',
      item_name: !폼.item_name.trim() ? '무엇을 위한 결제인지 입력해 주세요.' : '',
      연락처: 연락처오류(by, 폼),
    };
    set오류(새오류);
    if (!Object.values(새오류).some(Boolean)) set확인창(true);
  };

  const 보내기 = async () => {
    if (처리중) return;
    set처리중(true);
    요청번호.current = 요청번호.current || 새요청번호();
    try {
      const { data: res } = await axios.post('/api/pay-links', { amount: 금액, item_name: 폼.item_name.trim(), buyer_name: 폼.buyer_name.trim(), ...보낼연락처(by, 폼), memo: 폼.memo.trim(), minutes: 폼.minutes, req_key: 요청번호.current });
      요청번호.current = '';
      set결과(res.data);
      set폼(빈칸);
      if (page !== 1) setPage(1); else if (거르기 !== 'all') set거르기('all'); else load();
    } catch (e) {
      if (안됐음(e)) 요청번호.current = '';
      toast.error(오류글(e, 못받음)); load();
    } finally { set처리중(false); set확인창(false); }
  };

  const 다시보내기 = async () => {
    const 틀림 = 연락처오류(다시.by, 다시);
    if (틀림) { set다시((v) => ({ ...v, 오류: 틀림 })); return; }
    set처리중(true);
    try {
      const { data: res } = await axios.post(`/api/pay-links/${다시.row.id}/resend`, { ...보낼연락처(다시.by, 다시), minutes: 다시.minutes, req_key: 새요청번호() });
      set결과(res.data);
    } catch (e) { toast.error(오류글(e, 못받음)); } finally { set처리중(false); set다시(null); load(); }
  };
  const 메모저장 = async () => {
    set처리중(true);
    try {
      await axios.post(`/api/pay-links/${메모.row.id}/memo`, { memo: 메모.글.trim() });
      toast.success('메모를 저장했습니다.'); set메모(null); load();
    } catch (e) { toast.error(오류글(e, '메모를 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.')); } finally { set처리중(false); }
  };
  const 링크닫기 = async () => {
    set처리중(true);
    try {
      await axios.post(`/api/pay-links/${닫기.id}/close`);
      toast.success('링크를 닫았습니다. 이제 이 링크로는 결제할 수 없습니다.');
    } catch (e) { toast.error(오류글(e, '링크를 닫았는지 확인하지 못했습니다. 목록을 확인해 주세요.')); } finally { set처리중(false); set닫기(null); load(); }
  };
  const 남은금액 = (r) => (Number(r?.amount) || 0) - (Number(r?.refund_amount) || 0);
  const 환불하기 = async () => {
    const n = Number(숫자만(환불.amount)) || 0;
    if (!n || n > 남은금액(환불.row)) { set환불((v) => ({ ...v, 오류: `1원부터 ${원(남은금액(v.row))}까지 환불할 수 있습니다.` })); return; }
    set처리중(true);
    try {
      await axios.post(`/api/pay-links/${환불.row.id}/refund`, { amount: n, reason: 환불.reason.trim() });
      toast.success(`${원(n)}을 환불했습니다.`);
    } catch (e) { toast.error(오류글(e, '환불됐는지 확인하지 못했습니다. 1분쯤 뒤에 목록에서 확인해 주세요.'), { duration: 8000 }); } finally { set처리중(false); set환불(null); load(); }
  };
  const 복사 = async () => {
    try { await navigator.clipboard.writeText(결과.url); toast.success('링크를 복사했습니다.'); } catch (e) { toast.error('복사하지 못했습니다. 주소를 직접 선택해 복사해 주세요.'); }
  };

  const 줄들 = 목록?.content || [];
  const 빈목록글 = 줄들.length ? '' : !목록 ? '불러오는 중입니다.' : 목록.오류 || (거르기 === 'all' ? '아직 보낸 결제 링크가 없습니다.' : '여기에 해당하는 결제 링크가 없습니다.');
  const 작은글 = (글, 색 = 'text.secondary') => <Typography variant="caption" component="div" sx={{ color: 색, fontVariantNumeric: 'tabular-nums' }}>{글}</Typography>;
  const 금액글 = (r) => <>{원(r.amount)}{Number(r.refund_amount) > 0 && 작은글(`환불 ${원(r.refund_amount)}`, 'error.main')}</>;
  const 손님글 = (r) => {
    const 못감 = (r.phone && 문자글[r.sms]) || (r.email && 메일글[r.mail]);
    return <>{r.buyer_name || (r.phone || r.email ? '' : '-')}<Box sx={{ maxWidth: 170, overflow: 'hidden', textOverflow: 'ellipsis' }} title={r.email || undefined}>{작은글(r.phone ? 번호보기(r.phone) : r.email || '링크만 띄움')}</Box>{못감 && 작은글(못감, 'error.main')}</>;
  };
  // 보내는 방법 고르기 + 그 방법의 연락처 칸(보내기·다시 보내기가 같이 쓴다)
  const 방법고르기 = (지금, 고르기, 값, 적기, 틀림) => (
    <Box>
      <Typography variant="subtitle2" sx={{ mb: 1 }}>보내는 방법</Typography>
      <ToggleButtonGroup exclusive fullWidth color="primary" size="small" value={지금} onChange={(_, v) => v && 고르기(v)} aria-label="보내는 방법">
        {방법들.map((k) => (
          <ToggleButton key={k} value={k} sx={{ py: 1.1, px: 0.5, gap: 0.75, whiteSpace: 'nowrap', fontWeight: 600 }}><Icon icon={방법[k].아이콘} width={18} />{방법[k].이름}</ToggleButton>
        ))}
      </ToggleButtonGroup>
      {지금 === 'sms' && <TextField fullWidth sx={{ mt: 2 }} label="손님 휴대폰" required type="tel" placeholder="010-1234-5678" value={값.phone} error={!!틀림} helperText={틀림} inputProps={{ maxLength: 13 }}
        onChange={(e) => 적기('phone', 번호보기(e.target.value))} />}
      {지금 === 'mail' && <TextField fullWidth sx={{ mt: 2 }} label="손님 메일" required type="email" placeholder="name@example.com" value={값.email} error={!!틀림} helperText={틀림} inputProps={{ maxLength: 100, autoComplete: 'off' }}
        onChange={(e) => 적기('email', e.target.value)} />}
    </Box>
  );
  // 메모는 두 줄까지만 보이고, 누르면 전부 보고 고친다
  const 메모칸 = (r) => (
    <Box component="button" type="button" onClick={() => set메모({ row: r, 글: r.memo || '' })} title={r.memo ? '메모 보기·고치기' : undefined}
      sx={{ display: 'flex', alignItems: 'flex-start', gap: 0.5, mt: 0.5, p: 0, border: 0, bgcolor: 'transparent', cursor: 'pointer', font: 'inherit', fontSize: 12, lineHeight: 1.5, textAlign: 'left', color: r.memo ? 'text.primary' : 'text.secondary', '&:hover': { textDecoration: 'underline' } }}>
      <Box component="span" sx={{ mt: '2px', flexShrink: 0, lineHeight: 0 }}><Icon icon="mdi:note-text-outline" width={14} /></Box>
      <Box component="span" sx={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>{r.memo || '메모 적기'}</Box>
    </Box>
  );
  const 상태글 = (r) => (
    <>
      <Chip size="small" variant="outlined" label={(상태칩[r.status] || [r.status])[0]} color={(상태칩[r.status] || [])[1] || 'default'} />
      {r.paid_at ? 작은글(시각(r.paid_at)) : r.superseded ? 작은글('새 링크로 다시 보냄') : r.status !== 'closed' && 작은글(`기한 ${시각(r.expires_at)}`)}
    </>
  );
  const 단추들 = (r) => (
    <>
      {열림(r.status) && <Button size="small" color="inherit" sx={{ whiteSpace: 'nowrap' }} onClick={() => set닫기(r)}>링크 닫기</Button>}
      {!r.superseded && (열림(r.status) || ['failed', 'expired', 'closed'].includes(r.status)) && <Button size="small" variant="outlined" sx={{ whiteSpace: 'nowrap' }} onClick={() => set다시({ row: r, by: [r.phone && 'sms', r.email && 'mail'].find((k) => 방법들.includes(k)) || 'link', phone: 번호보기(r.phone), email: r.email || '', minutes: 1440 })}>다시 보내기</Button>}
      {r.refunds?.length > 0 && <Button size="small" color="inherit" sx={{ whiteSpace: 'nowrap' }} onClick={() => set내역(r)}>환불 내역</Button>}
      {환불됨(r.status) && <Button size="small" variant="outlined" color="error" onClick={() => set환불({ row: r, amount: 금액칸(남은금액(r)), reason: '' })}>환불</Button>}
    </>
  );

  const 머리 = (
    <Box>
      <Typography variant="h5">결제 링크 보내기</Typography>
      <Typography variant="body2" sx={{ color: 'text.secondary', mt: 0.5 }}>
        미수금, 예약금, 추가 금액, 전화나 카카오톡으로 받은 주문을 결제 링크로 받습니다. 손님은 링크를 열어 바로 결제합니다.
      </Typography>
    </Box>
  );
  if (!themeDnsData?.id) return null;   // 몰 정보를 읽기 전 — 「쓸 수 없습니다」가 잠깐 비치지 않게
  if (!쓸수있음) {
    return (
      <Container maxWidth="lg"><Stack spacing={2.5}>{머리}
        <Alert severity="info">이 쇼핑몰은 아직 링크결제를 쓸 수 없습니다. 본사(SHOPGO)에 링크결제 연결을 요청해 주세요.</Alert>
      </Stack></Container>
    );
  }

  return (
    <Container maxWidth="lg">
      <Stack spacing={2.5}>
        {머리}

        <Card sx={{ p: { xs: 2, md: 3 } }}>
          <Grid container spacing={3}>
            <Grid item xs={12} md={7}>
              <Stack spacing={2}>
                <TextField label="결제 금액" required value={폼.amount} onChange={(e) => 바꾸기('amount', 금액칸(e.target.value))} error={!!오류.amount} helperText={오류.amount}
                  inputProps={{ inputMode: 'numeric' }} InputProps={{ endAdornment: <InputAdornment position="end">원</InputAdornment> }} />
                <TextField label="결제 내용" required value={폼.item_name} onChange={(e) => 바꾸기('item_name', e.target.value)} error={!!오류.item_name}
                  helperText={오류.item_name || '손님에게 상품 이름으로 보입니다. 예: 11월 미수금, 12월 30일 예약금'} inputProps={{ maxLength: 100 }} />
                {방법고르기(by, (v) => { set고른방법(v); set오류((p) => ({ ...p, 연락처: '' })); }, 폼, (k, v) => { 바꾸기(k, v); set오류((p) => ({ ...p, 연락처: '' })); }, 오류.연락처)}
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                  <TextField fullWidth label="손님 이름(선택)" value={폼.buyer_name} onChange={(e) => 바꾸기('buyer_name', e.target.value)} inputProps={{ maxLength: 50 }} />
                  <TextField fullWidth select label="결제 기한" value={폼.minutes} onChange={(e) => 바꾸기('minutes', Number(e.target.value))} helperText={`${기한글(폼.minutes)} 결제할 수 있습니다.`}>
                    {기한들.map(([v, 글]) => <MenuItem key={v} value={v}>{글}</MenuItem>)}
                  </TextField>
                </Stack>
                <TextField label="메모(선택)" multiline minRows={2} maxRows={8} value={폼.memo} onChange={(e) => 바꾸기('memo', e.target.value)} helperText={메모설명} inputProps={{ maxLength: 메모최대 }} />
                <Box>
                  <Button size="large" variant="contained" onClick={확인하기} startIcon={<Icon icon={방법[by].아이콘} />}>
                    결제 {방법[by].단추 === '링크 만들기' ? '링크 만들기' : `링크 ${방법[by].단추}`}
                  </Button>
                </Box>
              </Stack>
            </Grid>
            <Grid item xs={12} md={5}>
              <Typography variant="subtitle2" sx={{ mb: 1 }}>{by === 'link' ? '링크만 띄웁니다' : `손님이 받을 ${방법[by].이름}`}</Typography>
              <Box sx={{ p: 2, borderRadius: 1.5, bgcolor: 'grey.100', whiteSpace: 'pre-wrap', wordBreak: 'keep-all', overflowWrap: 'anywhere', fontSize: 14, lineHeight: 1.7 }}>
                {by === 'sms' && 문자미리보기({ 몰, 줄: 미리줄, 문의 })}
                {by === 'link' && '단추를 누르면 결제 링크와 QR이 화면에 뜹니다. 문자와 메일은 나가지 않습니다.\n\n링크를 복사해 카카오톡 등으로 보내거나, 손님에게 QR을 보여 주세요.'}
                {by === 'mail' && (
                  <>
                    <Box sx={{ color: 'text.secondary', fontSize: 13, mb: 1.5 }}>보낸 사람: {몰}<br />제목: [{몰}] {금액 ? 원(금액) : '(금액)'} 결제 링크</Box>
                    <Box sx={{ p: 2, bgcolor: 'background.paper', borderRadius: 1 }}>
                      <Box sx={{ fontWeight: 700, mb: 1.5 }}>{몰}에서 보내는 결제 링크입니다.</Box>
                      {미리줄.map(([k, v]) => <Stack key={k} direction="row" spacing={2} sx={{ py: 0.75, borderBottom: '1px solid', borderColor: 'divider' }}><Box sx={{ width: 64, flexShrink: 0, color: 'text.secondary' }}>{k}</Box><Box sx={{ fontWeight: 600 }}>{v}</Box></Stack>)}
                      <Box sx={{ my: 2, py: 1.25, bgcolor: '#111', color: '#fff', textAlign: 'center', fontWeight: 700, borderRadius: 0.75 }}>결제하기</Box>
                      <Box sx={{ color: 'text.secondary', fontSize: 13 }}>{끝말('메일을', 문의).join('\n')}</Box>
                    </Box>
                  </>
                )}
              </Box>
            </Grid>
          </Grid>
        </Card>

        <Card>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5, justifyContent: 'space-between', alignItems: 'center', p: { xs: 2, md: 3 }, pb: 2 }}>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
              {거르기들.map(([k, 글]) => (
                <Chip key={k} label={`${글}${목록?.counts ? ` ${목록.counts[k] ?? 0}` : ''}`} color={거르기 === k ? 'primary' : 'default'} variant={거르기 === k ? 'filled' : 'outlined'}
                  onClick={() => { set거르기(k); setPage(1); }} />
              ))}
            </Box>
            {목록?.month && <Typography variant="body2" sx={{ color: 'text.secondary' }}>이번 달 결제 {Number(목록.month.count || 0).toLocaleString()}건 · {원(목록.month.amount)}(환불 제외)</Typography>}
          </Box>
          {/* 노트북(1366)에서 옆으로 밀리지 않게 날짜를 짧게 쓰고, 휴대폰에서는 표 대신 카드로 쌓는다 */}
          <TableContainer sx={{ overflowX: 'auto', display: { xs: 'none', md: 'block' } }}>
            <Table size="small" sx={{ minWidth: 860 }}>
              <TableHead>
                <TableRow sx={{ '& th': { whiteSpace: 'nowrap' } }}>
                  <TableCell>보낸 시각</TableCell><TableCell>결제 내용</TableCell><TableCell align="right">금액</TableCell><TableCell>손님</TableCell>
                  <TableCell>상태</TableCell><TableCell align="right">관리</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {빈목록글 && <TableRow><TableCell colSpan={6} align="center" sx={{ py: 5, color: 'text.secondary' }}>{빈목록글}</TableCell></TableRow>}
                {줄들.map((r) => (
                  <TableRow key={r.id} hover>
                    <TableCell sx={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{시각(r.created_at)}</TableCell>
                    <TableCell sx={{ minWidth: 170, wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>{r.item_name}{메모칸(r)}</TableCell>
                    <TableCell align="right" sx={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{금액글(r)}</TableCell>
                    <TableCell sx={{ whiteSpace: 'nowrap' }}>{손님글(r)}</TableCell>
                    <TableCell sx={{ whiteSpace: 'nowrap' }}>{상태글(r)}</TableCell>
                    <TableCell align="right"><Stack direction="row" spacing={0.5} justifyContent="flex-end">{단추들(r)}</Stack></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
          <Box sx={{ display: { xs: 'block', md: 'none' } }}>
            {빈목록글 && <Typography variant="body2" align="center" sx={{ py: 5, color: 'text.secondary' }}>{빈목록글}</Typography>}
            {줄들.map((r) => (
              <Box key={r.id} sx={{ px: 2, py: 1.75, borderTop: '1px solid', borderColor: 'divider' }}>
                <Stack direction="row" justifyContent="space-between" spacing={2}>
                  <Typography variant="subtitle2" sx={{ wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>{r.item_name}</Typography>
                  <Box sx={{ textAlign: 'right', flexShrink: 0, fontWeight: 700, fontSize: 15 }}>{금액글(r)}</Box>
                </Stack>
                <Stack direction="row" justifyContent="space-between" alignItems="flex-end" spacing={2} sx={{ mt: 1 }}>
                  <Box sx={{ fontSize: 14 }}>{손님글(r)}</Box>
                  <Box sx={{ textAlign: 'right' }}>{상태글(r)}</Box>
                </Stack>
                {메모칸(r)}
                <Stack direction="row" justifyContent="flex-end" spacing={0.5} sx={{ mt: 1 }}>{단추들(r)}</Stack>
              </Box>
            ))}
          </Box>
          {Math.ceil((목록?.total || 0) / 쪽크기) > 1 && (
            <Stack alignItems="center" sx={{ py: 2 }}><Pagination size="small" count={Math.ceil(목록.total / 쪽크기)} page={Number(page) || 1} onChange={(_, p) => setPage(p)} /></Stack>
          )}
        </Card>
      </Stack>

      {/* 보내기 전 확인 — 금액·번호를 잘못 적으면 남에게 결제 링크가 간다 */}
      <Dialog open={확인창} onClose={() => !처리중 && set확인창(false)} fullWidth maxWidth="xs">
        <DialogTitle>{by === 'link' ? '이대로 링크를 만들까요?' : by === 'sms' ? '이대로 문자를 보낼까요?' : '이대로 메일을 보낼까요?'}</DialogTitle>
        <DialogContent>
          <Typography variant="h4" sx={{ mb: 1.5 }}>{원(금액)}</Typography>
          <Stack spacing={0.75}>
            {[['결제 내용', 폼.item_name.trim()], ...(폼.buyer_name.trim() ? [['손님', 폼.buyer_name.trim()]] : []), by === 'link' ? ['보내는 방법', '링크만 띄우기'] : [방법[by].받는곳, 폼[방법[by].칸].trim()], ['결제 기한', `${기한이름(폼.minutes)} (${기한글(폼.minutes)})`], ...(폼.memo.trim() ? [['메모', 폼.memo.trim()]] : [])].map(([k, v]) => (
              <Stack key={k} direction="row" spacing={2}>
                <Typography variant="body2" sx={{ color: 'text.secondary', width: 72, flexShrink: 0 }}>{k}</Typography>
                <Typography variant="body2" sx={{ fontWeight: 600, wordBreak: 'break-word', whiteSpace: 'pre-line' }}>{v}</Typography>
              </Stack>
            ))}
          </Stack>
        </DialogContent>
        <DialogActions sx={{ p: 2 }}>
          <Button onClick={() => set확인창(false)} disabled={처리중}>고치기</Button>
          <Button variant="contained" onClick={보내기} disabled={처리중}>{처리중 ? '처리 중' : 방법[by].단추}</Button>
        </DialogActions>
      </Dialog>

      {/* 만든 링크 — 주소를 볼 수 있는 때는 지금뿐이다. 실수로 바깥을 눌러 닫히지 않게 단추로만 닫는다 */}
      <Dialog open={!!결과} fullWidth maxWidth="xs">
        {결과 && (
          <>
            <DialogTitle>{결과.sms === 'sent' ? '결제 링크를 문자로 보냈습니다' : 결과.mail === 'sent' ? '결제 링크를 메일로 보냈습니다' : '결제 링크를 만들었습니다'}</DialogTitle>
            <DialogContent>
              {((결과.phone && 결과.sms !== 'sent') || (결과.email && 결과.mail !== 'sent')) && (
                <Alert severity="error" sx={{ mb: 2 }}>
                  {[결과.sms, 결과.mail].includes('unknown') ? `${결과.phone ? '문자가' : '메일이'} 갔는지 확인하지 못했습니다. 손님에게 받았는지 물어보시거나 아래 링크를 복사해 보내 주세요.` : `${결과.phone ? '문자를' : '메일을'} 보내지 못했습니다. 아래 링크를 복사해 손님에게 보내 주세요.`}
                </Alert>
              )}
              <Typography variant="body2" sx={{ mb: 2, overflowWrap: 'anywhere' }}>{결과.sms === 'sent' ? `${번호보기(결과.phone)} · ` : 결과.mail === 'sent' ? `${결과.email} · ` : ''}{결과.item_name} · {원(결과.amount)}
                {결과.mail === 'sent' && <Box component="span" sx={{ display: 'block', color: 'text.secondary', mt: 0.5, wordBreak: 'keep-all' }}>손님이 메일을 못 찾으면 스팸함을 봐 달라고 알려 주세요.</Box>}</Typography>
              <Stack alignItems="center" sx={{ mb: 2 }}><Box sx={{ p: 1.5, bgcolor: '#fff', borderRadius: 1, border: '1px solid #eee', lineHeight: 0 }}><QRCodeCanvas value={결과.url} size={148} /></Box></Stack>
              <Stack direction="row" spacing={1}>
                <TextField fullWidth size="small" value={결과.url} InputProps={{ readOnly: true }} inputProps={{ 'aria-label': '결제 링크' }} onFocus={(e) => e.target.select()} />
                <Button variant="outlined" onClick={복사} sx={{ flexShrink: 0 }}>복사</Button>
              </Stack>
              <Typography variant="caption" component="div" sx={{ color: 'text.secondary', mt: 1.5, wordBreak: 'keep-all' }}>
                이 창을 닫으면 주소를 다시 볼 수 없습니다. 나중에 필요하면 목록에서 「다시 보내기」를 눌러 새 링크를 만드세요.
              </Typography>
            </DialogContent>
            <DialogActions sx={{ p: 2 }}><Button variant="contained" onClick={() => set결과(null)}>닫기</Button></DialogActions>
          </>
        )}
      </Dialog>

      <Dialog open={!!다시} onClose={() => !처리중 && set다시(null)} fullWidth maxWidth="xs">
        {다시 && (
          <>
            <DialogTitle>결제 링크 다시 보내기</DialogTitle>
            <DialogContent>
              <Typography variant="body2" sx={{ mb: 2, wordBreak: 'keep-all' }}>
                {다시.row.item_name} · {원(다시.row.amount)}<br />
                {열림(다시.row.status) ? '새 링크를 만듭니다. 앞서 보낸 링크는 닫혀서 두 번 결제되지 않습니다.' : '같은 내용으로 새 링크를 만듭니다.'}
              </Typography>
              <Stack spacing={2}>
                {방법고르기(다시.by, (v) => set다시((p) => ({ ...p, by: v, 오류: '' })), 다시, (k, v) => set다시((p) => ({ ...p, [k]: v, 오류: '' })), 다시.오류)}
                <TextField select label="결제 기한" value={다시.minutes} onChange={(e) => set다시((v) => ({ ...v, minutes: Number(e.target.value) }))}>
                  {기한들.map(([v, 글]) => <MenuItem key={v} value={v}>{글}</MenuItem>)}
                </TextField>
              </Stack>
            </DialogContent>
            <DialogActions sx={{ p: 2 }}>
              <Button onClick={() => set다시(null)} disabled={처리중}>취소</Button>
              <Button variant="contained" onClick={다시보내기} disabled={처리중}>{처리중 ? '처리 중' : 방법[다시.by].단추}</Button>
            </DialogActions>
          </>
        )}
      </Dialog>

      <Dialog open={!!닫기} onClose={() => !처리중 && set닫기(null)} fullWidth maxWidth="xs">
        {닫기 && (
          <>
            <DialogTitle>링크를 닫을까요?</DialogTitle>
            <DialogContent><Typography variant="body2" sx={{ wordBreak: 'keep-all' }}>{닫기.item_name} · {원(닫기.amount)}<br />닫으면 손님이 이 링크로 결제할 수 없습니다. 손님에게 따로 알림이 가지는 않습니다.</Typography></DialogContent>
            <DialogActions sx={{ p: 2 }}>
              <Button onClick={() => set닫기(null)} disabled={처리중}>취소</Button>
              <Button variant="contained" color="error" onClick={링크닫기} disabled={처리중}>{처리중 ? '처리 중' : '링크 닫기'}</Button>
            </DialogActions>
          </>
        )}
      </Dialog>

      <Dialog open={!!환불} onClose={() => !처리중 && set환불(null)} fullWidth maxWidth="xs">
        {환불 && (
          <>
            <DialogTitle>환불하기</DialogTitle>
            <DialogContent>
              <Typography variant="body2" sx={{ mb: 2 }}>{환불.row.item_name}{환불.row.buyer_name ? ` · ${환불.row.buyer_name}` : ''}{환불.row.appr_num ? <><br />승인번호 {환불.row.appr_num}</> : null}<br />환불할 수 있는 금액 {원(남은금액(환불.row))}</Typography>
              <Stack spacing={2}>
                <TextField label="환불 금액" value={환불.amount} error={!!환불.오류} helperText={환불.오류 || '일부만 환불하려면 금액을 고치세요.'} inputProps={{ inputMode: 'numeric' }}
                  InputProps={{ endAdornment: <InputAdornment position="end">원</InputAdornment> }} onChange={(e) => set환불((v) => ({ ...v, amount: 금액칸(e.target.value), 오류: '' }))} />
                <TextField label="환불 사유(선택)" value={환불.reason} onChange={(e) => set환불((v) => ({ ...v, reason: e.target.value }))} inputProps={{ maxLength: 100 }} helperText="기록에만 남고 손님에게는 보이지 않습니다." />
              </Stack>
              <Alert severity="warning" sx={{ mt: 2 }}>환불은 되돌릴 수 없습니다.</Alert>
            </DialogContent>
            <DialogActions sx={{ p: 2 }}>
              <Button onClick={() => set환불(null)} disabled={처리중}>취소</Button>
              <Button variant="contained" color="error" onClick={환불하기} disabled={처리중}>{처리중 ? '처리 중' : `${환불.amount || 0}원 환불`}</Button>
            </DialogActions>
          </>
        )}
      </Dialog>

      <Dialog open={!!메모} onClose={() => !처리중 && set메모(null)} fullWidth maxWidth="xs">
        {메모 && (
          <>
            <DialogTitle>메모</DialogTitle>
            <DialogContent>
              <Typography variant="body2" sx={{ mb: 2, wordBreak: 'keep-all' }}>{메모.row.item_name} · {원(메모.row.amount)}</Typography>
              <TextField fullWidth multiline minRows={4} maxRows={12} autoFocus value={메모.글} onChange={(e) => set메모((v) => ({ ...v, 글: e.target.value }))} helperText={메모설명} inputProps={{ maxLength: 메모최대, 'aria-label': '메모' }} />
            </DialogContent>
            <DialogActions sx={{ p: 2 }}>
              <Button onClick={() => set메모(null)} disabled={처리중}>취소</Button>
              <Button variant="contained" onClick={메모저장} disabled={처리중 || 메모.글.trim() === (메모.row.memo || '')}>{처리중 ? '처리 중' : '저장'}</Button>
            </DialogActions>
          </>
        )}
      </Dialog>

      <Dialog open={!!내역} onClose={() => set내역(null)} fullWidth maxWidth="xs">
        {내역 && (
          <>
            <DialogTitle>환불 내역</DialogTitle>
            <DialogContent>
              <Typography variant="body2" sx={{ mb: 1 }}>{내역.item_name} · 결제 {원(내역.amount)}</Typography>
              {내역.refunds.map((x, i) => (
                <Stack key={i} direction="row" justifyContent="space-between" spacing={2} sx={{ py: 1.25, borderTop: '1px solid', borderColor: 'divider' }}>
                  <Box>{작은글(시각(x.created_at))}<Typography variant="body2" sx={{ wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>{x.reason || '사유 없음'}</Typography></Box>
                  <Typography variant="subtitle2" sx={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{원(x.amount)}</Typography>
                </Stack>
              ))}
            </DialogContent>
            <DialogActions sx={{ p: 2 }}><Button variant="contained" onClick={() => set내역(null)}>닫기</Button></DialogActions>
          </>
        )}
      </Dialog>
    </Container>
  );
};

PayLinks.getLayout = (page) => <ManagerLayout>{page}</ManagerLayout>;

export default PayLinks;
