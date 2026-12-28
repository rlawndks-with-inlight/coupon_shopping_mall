import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert, Avatar, Box, Button, Card, Container, IconButton, MenuItem, Stack, Table, TableBody, TableCell,
  TableContainer, TableHead, TableRow, TextField, Typography,
} from '@mui/material';
import { Icon } from '@iconify/react';
import axios from 'axios';
import ManagerLayout from 'src/layouts/manager/ManagerLayout';
import { useAuthContext } from 'src/layouts/manager/auth/useAuthContext';
import { useSettingsContext } from 'src/components/settings';
import { SHOPGO_MASTER_ID } from 'src/utils/is-shopgo';
import { commarNumber, returnMoment } from 'src/utils/function';

// 가맹점별 매출 — 최상위 관리자(level 50)만 본다(사장님 요청 2026-12-28).
// 서버(merchant_application.controller sales)가 50 미만은 막는다. 이 화면의 등급 확인은 안내용이다.
// 계산은 백엔드 utils.js/merchant-sales.js. 「가맹점 현황」·본사 대시보드는 시험 결제까지 더한 예전 집계라 여기보다 크다.

const 숫자칸 = { whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' };
// 휴대폰에서는 날짜 두 칸이 한 줄을 반씩 나눠 쓴다
const 날짜칸 = { flex: { xs: 1, sm: 'none' }, minWidth: 0, '& input': { px: { xs: 1, sm: 1.75 } } };
const 카드머리 = { display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center', justifyContent: 'space-between' };
const 두자리 = (n) => String(n).padStart(2, '0');
const 달끝 = (y, m) => new Date(y, m, 0).getDate();
const 달기간 = (ym) => { const [y, m] = ym.split('-').map(Number); return { s_dt: `${ym}-01`, e_dt: `${ym}-${두자리(달끝(y, m))}` }; };
const 달옮김 = (ym, n) => { const [y, m] = ym.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${두자리(d.getMonth() + 1)}`; };
const 달이름 = (ym) => { const [y, m] = ym.split('-'); return `${y}년 ${Number(m)}월`; };
// 고른 기간이 딱 한 달이면 그 달
const 고른달 = ({ s_dt, e_dt }) => (s_dt && s_dt.endsWith('-01') && 달기간(s_dt.slice(0, 7)).e_dt === e_dt ? s_dt.slice(0, 7) : '');
const 원 = (n) => `${commarNumber(Number(n) || 0)}원`;
const 건 = (n) => `${commarNumber(Number(n) || 0)}건`;

const 불러오기 = async (기간) => {
  const { data: res } = await axios.get('/api/merchant-application/sales', { params: 기간 });
  if (res?.result !== 100) throw new Error(res?.message || '매출을 불러오지 못했습니다.');
  return res.data;
};

const SummaryBox = ({ label, value, sub, strong }) => (
  <Card sx={{ p: { xs: 2, sm: 2.5 }, minWidth: 0 }}>
    <Typography variant="subtitle2" color="text.secondary">{label}</Typography>
    <Typography variant="h4" sx={{ lineHeight: 1.3, fontSize: { xs: strong ? 24 : 18, sm: 24 }, ...(strong ? { color: 'primary.main' } : {}), ...숫자칸 }}>{value}</Typography>
    {sub && <Typography variant="body2" color="text.secondary">{sub}</Typography>}
  </Card>
);
const AmountCell = ({ amount, count, minus }) => (
  <>
    <Typography variant="body2" sx={숫자칸}>{minus && Number(amount) > 0 ? '−' : ''}{원(amount)}</Typography>
    <Typography variant="caption" color="text.secondary" sx={숫자칸}>{건(count)}</Typography>
  </>
);

const MerchantSales = () => {
  const { user } = useAuthContext();
  const { themeDnsData } = useSettingsContext();
  const 최상위 = Number(user?.level) >= 50;
  const 본사 = Number(themeDnsData?.id) === SHOPGO_MASTER_ID;
  const 이번달 = returnMoment().slice(0, 7);

  const [기간, set기간] = useState({ s_dt: '', e_dt: '' });
  const [자료, set자료] = useState(null);
  const [전체자료, set전체자료] = useState(null);
  const [오류, set오류] = useState('');
  const [다시, set다시] = useState(0);
  const [모두, set모두] = useState(false);
  const [월별몰, set월별몰] = useState('all');
  const 조회번호 = useRef(0);

  const 거꾸로 = Boolean(기간.s_dt && 기간.e_dt && 기간.s_dt > 기간.e_dt);
  const 전체기간 = !기간.s_dt && !기간.e_dt;

  useEffect(() => {
    if (!최상위 || !본사 || 거꾸로) return;
    const 이번 = ++조회번호.current;
    set오류('');
    불러오기(기간)
      .then((d) => { if (이번 !== 조회번호.current) return; set자료(d); if (전체기간) set전체자료(d); })
      .catch((e) => { if (이번 !== 조회번호.current) return; set자료(null); set오류(e?.response?.data?.message || e?.message || '매출을 불러오지 못했습니다.'); });
    // 월별 표는 고른 기간과 상관없이 전체를 보여 준다. 첫 조회가 실패했을 때만 여기서 따로 받는다.
    if (!전체기간 && !전체자료) 불러오기({}).then((d) => set전체자료((p) => p ?? d)).catch(() => {});
  }, [최상위, 본사, 기간, 다시]);

  const 보일몰 = useMemo(() => (자료?.merchants ?? []).filter((m) => 모두 || m.paid_count > 0), [자료, 모두]);
  const 결제없는몰 = (자료?.merchants ?? []).filter((m) => !(m.paid_count > 0)).length;
  const 매출있던몰 = (전체자료?.merchants ?? []).filter((m) => m.paid_count > 0);
  const 월별줄 = 월별몰 === 'all' ? 전체자료?.months ?? [] : 매출있던몰.find((m) => String(m.id) === 월별몰)?.months ?? [];

  if (!최상위) return <Card sx={{ p: 3 }}><Typography>최상위 관리자만 볼 수 있는 화면입니다.</Typography></Card>;
  if (themeDnsData?.id && !본사) return <Card sx={{ p: 3 }}><Typography>본사 관리자 주소에서만 볼 수 있는 화면입니다.</Typography></Card>;

  const 달 = 고른달(기간);
  const 기간글 = 전체기간 ? '전체 기간' : 달 ? 달이름(달) : `${기간.s_dt || '처음'} ~ ${기간.e_dt || '오늘'}`;
  const 합 = 자료?.summary;

  return (
    <Container maxWidth="xl">
      <Stack spacing={3}>
        <Stack spacing={0.5}>
          <Typography variant="h5">가맹점 매출</Typography>
          <Typography variant="body2" color="text.secondary">
            주문한 날을 기준으로 셉니다. 취소한 금액도 주문한 날의 매출에서 뺍니다. 최상위 관리자만 볼 수 있습니다.
          </Typography>
        </Stack>

        <Card sx={{ p: 2 }}>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5, alignItems: 'center' }}>
            <Button variant={전체기간 ? 'contained' : 'outlined'} onClick={() => set기간({ s_dt: '', e_dt: '' })}>전체</Button>
            <Button variant={달 === 이번달 ? 'contained' : 'outlined'} onClick={() => set기간(달기간(이번달))}>이번 달</Button>
            <Button variant={달 === 달옮김(이번달, -1) ? 'contained' : 'outlined'} onClick={() => set기간(달기간(달옮김(이번달, -1)))}>지난달</Button>
            <Stack direction="row" alignItems="center" sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 1 }}>
              <IconButton aria-label="이전 달" onClick={() => set기간(달기간(달옮김(달 || 이번달, -1)))}><Icon icon="eva:arrow-ios-back-fill" /></IconButton>
              <Typography variant="subtitle2" sx={{ minWidth: 92, textAlign: 'center', ...숫자칸 }}>{달 ? 달이름(달) : '월 선택'}</Typography>
              <IconButton aria-label="다음 달" disabled={(달 || 이번달) >= 이번달} onClick={() => set기간(달기간(달옮김(달 || 이번달, 1)))}><Icon icon="eva:arrow-ios-forward-fill" /></IconButton>
            </Stack>
            <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', width: { xs: 1, sm: 'auto' } }}>
              <TextField size="small" type="date" label="시작일" sx={날짜칸} InputLabelProps={{ shrink: true }} value={기간.s_dt} error={거꾸로}
                onChange={(e) => set기간((p) => ({ ...p, s_dt: e.target.value }))} />
              <Typography color="text.secondary">~</Typography>
              <TextField size="small" type="date" label="종료일" sx={날짜칸} InputLabelProps={{ shrink: true }} value={기간.e_dt} error={거꾸로}
                onChange={(e) => set기간((p) => ({ ...p, e_dt: e.target.value }))} />
            </Box>
          </Box>
          {거꾸로 && <Typography variant="body2" color="error" sx={{ mt: 1 }}>시작일이 종료일보다 늦습니다.</Typography>}
        </Card>

        {오류 && (
          <Alert severity="error" action={<Button color="inherit" size="small" onClick={() => set다시((n) => n + 1)}>다시 불러오기</Button>}>{오류}</Alert>
        )}

        <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr 1fr', sm: 'repeat(3, 1fr)' }, '& > :first-of-type': { gridColumn: { xs: '1 / -1', sm: 'auto' } } }}>
          <SummaryBox strong label={`실제 매출 · ${기간글}`} value={합 ? 원(합.sales) : '-'} sub={합 ? `주문 ${건(합.count)}` : ''} />
          <SummaryBox label="결제액" value={합 ? 원(합.paid) : '-'} sub={합 ? `주문 ${건(합.paid_count)}` : ''} />
          <SummaryBox label="취소액" value={합 ? 원(합.cancel) : '-'} sub={합 ? `전체취소 ${건(합.cancel_count)}${합.partial_count ? ` · 부분취소 ${건(합.partial_count)}` : ''}` : ''} />
        </Box>

        <Card>
          <Box sx={{ ...카드머리, p: 2 }}>
            <Typography variant="h6">가맹점별</Typography>
            {결제없는몰 > 0 && (
              <Button size="small" onClick={() => set모두((v) => !v)}>
                {모두 ? '결제가 있는 가맹점만 보기' : `결제가 없는 가맹점 ${결제없는몰}곳도 보기`}
              </Button>
            )}
          </Box>
          <TableContainer sx={{ overflowX: 'auto' }}>
            <Table size="small" sx={{ minWidth: 560 }}>
              <TableHead>
                <TableRow>
                  <TableCell>가맹점</TableCell>
                  <TableCell align="right">실제 매출</TableCell>
                  <TableCell align="right">결제액</TableCell>
                  <TableCell align="right">취소액</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {!자료 ? (
                  <TableRow><TableCell colSpan={4} align="center" sx={{ py: 5, color: 'text.secondary' }}>{오류 ? '불러오지 못했습니다.' : '불러오는 중…'}</TableCell></TableRow>
                ) : 보일몰.length === 0 ? (
                  <TableRow><TableCell colSpan={4} align="center" sx={{ py: 5, color: 'text.secondary' }}>이 기간에 결제가 없습니다.</TableCell></TableRow>
                ) : 보일몰.map((m) => (
                  <TableRow key={m.id} hover>
                    <TableCell>
                      <Stack direction="row" spacing={1.5} alignItems="center">
                        <Avatar src={m.logo_img} alt="" sx={{ width: 32, height: 32 }}>{(m.name || '?').slice(0, 1)}</Avatar>
                        <Box sx={{ minWidth: 0 }}>
                          <Typography variant="subtitle2" noWrap>{m.name}{Number(m.is_delete) === 1 ? ' (폐점)' : ''}</Typography>
                          <Typography variant="caption" color="text.secondary" noWrap component="div">{m.dns}</Typography>
                        </Box>
                      </Stack>
                    </TableCell>
                    <TableCell align="right">
                      <Typography variant="subtitle2" sx={숫자칸}>{원(m.sales)}</Typography>
                      <Typography variant="caption" color="text.secondary" sx={숫자칸}>{건(m.count)}</Typography>
                    </TableCell>
                    <TableCell align="right"><AmountCell amount={m.paid} count={m.paid_count} /></TableCell>
                    <TableCell align="right"><AmountCell minus amount={m.cancel} count={m.cancel_count + m.partial_count} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        </Card>

        <Card>
          <Box sx={{ ...카드머리, p: 2 }}>
            <Typography variant="h6">월별</Typography>
            <TextField select size="small" label="가맹점" value={월별몰} onChange={(e) => set월별몰(e.target.value)} sx={{ minWidth: 200 }}>
              <MenuItem value="all">전체 가맹점</MenuItem>
              {매출있던몰.map((m) => <MenuItem key={m.id} value={String(m.id)}>{m.name}</MenuItem>)}
            </TextField>
          </Box>
          <TableContainer sx={{ overflowX: 'auto' }}>
            <Table size="small" sx={{ minWidth: 560 }}>
              <TableHead>
                <TableRow>
                  <TableCell>주문한 달</TableCell>
                  <TableCell align="right">실제 매출</TableCell>
                  <TableCell align="right">결제액</TableCell>
                  <TableCell align="right">취소액</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {월별줄.length === 0 ? (
                  <TableRow><TableCell colSpan={4} align="center" sx={{ py: 5, color: 'text.secondary' }}>{전체자료 ? '아직 매출이 없습니다.' : 오류 ? '불러오지 못했습니다.' : '불러오는 중…'}</TableCell></TableRow>
                ) : 월별줄.map((r) => (
                  <TableRow key={r.ym} hover selected={달 === r.ym}>
                    <TableCell><Button size="small" color="inherit" sx={{ px: 0.5, ml: -0.5, whiteSpace: 'nowrap' }} onClick={() => set기간(달기간(r.ym))} title="이 달의 가맹점별 매출 보기">{달이름(r.ym)}</Button></TableCell>
                    <TableCell align="right">
                      <Typography variant="subtitle2" sx={숫자칸}>{원(r.sales)}</Typography>
                      <Typography variant="caption" color="text.secondary" sx={숫자칸}>{건(r.count)}</Typography>
                    </TableCell>
                    <TableCell align="right"><AmountCell amount={r.paid} count={r.paid_count} /></TableCell>
                    <TableCell align="right"><AmountCell minus amount={r.cancel} count={r.cancel_count + r.partial_count} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        </Card>

        {자료?.excluded?.length > 0 && (
          <Card sx={{ p: 2 }}>
            <Typography variant="subtitle1">매출에 넣지 않은 결제</Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>주문 목록에는 결제완료로 보이지만 실제로 돈이 들어온 결제가 아닙니다.</Typography>
            <Stack spacing={0.5}>
              {자료.excluded.map((x) => (
                <Typography key={x.id} variant="body2" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                  <b>{x.name}</b> {건(x.count)} {원(x.amount)}
                  <Box component="span" sx={{ color: 'text.secondary' }}>
                    {' · '}{x.reason === 'before_live' ? `${x.live_from} 실제 결제를 시작하기 전의 시험 결제` : '실제 결제용 키가 없는 몰의 주문'}
                  </Box>
                </Typography>
              ))}
            </Stack>
          </Card>
        )}
      </Stack>
    </Container>
  );
};
MerchantSales.getLayout = (page) => <ManagerLayout>{page}</ManagerLayout>;
export default MerchantSales;
