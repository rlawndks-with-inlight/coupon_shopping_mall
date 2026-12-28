import { Fragment, useEffect, useState } from "react";
import {
  Alert, Box, Button, Card, Chip, Container, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel,
  Pagination, Stack, Switch, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Typography,
} from "@mui/material";
import axios from "axios";
import toast from "react-hot-toast";
import ManagerLayout from "src/layouts/manager/ManagerLayout";
import { useSettingsContext } from "src/components/settings";
import { 링크결제몰인가 } from "src/utils/pay-link";

// 새 주문 알림(문자) — 가맹점 관리자가 자기 몰 것을 직접 켜고 받을 번호를 넣는다(2026-12-28 사장님). 본사 화면에는 없다.
//   결제가 완료되면 저장된 휴대폰으로 문자를 보낸다. 서버: controllers/order_alert.controller.js, utils.js/order-alert.js
//   권한은 서버가 본다 — 그 몰의 관리자(레벨 40 이상)만. 메뉴는 설정관리 › 새 주문 알림(샵고 가맹점만).
//   스위치와 번호는 「저장」을 눌러야 바뀐다. 시험 문자는 저장된 번호로만 간다.

const 번호보기 = (n) => {
  const d = String(n ?? '').replace(/[^0-9]/g, '').slice(0, 11);
  if (d.length === 11) return `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`;
  return d;
};
const 숫자만 = (v) => String(v ?? '').replace(/[^0-9]/g, '');
const 시각 = (v) => String(v ?? '').replace('T', ' ').slice(0, 16);
const 상태칩 = { sent: ['보냄', 'success'], failed: ['실패', 'error'], pending: ['보내는 중', 'default'] };
const 종류글 = { new_order: '새 주문', pay_link: '결제 링크', test: '시험 문자' };
const 오류글 = (e, 기본) => e?.response?.data?.message || 기본;
const 쪽크기 = 10;

const OrderAlertPage = () => {
  const { themeDnsData } = useSettingsContext();
  const [info, setInfo] = useState(null); // 서버에 저장된 값 { ready, new_order_on, phones, max_phones, sample, month_orders, month_sent }
  const [막힘, set막힘] = useState('');
  const [on, setOn] = useState(false);
  const [phones, setPhones] = useState(['']);
  const [saving, setSaving] = useState(false);
  const [testOpen, setTestOpen] = useState(false);
  const [testing, setTesting] = useState(false);
  const [logs, setLogs] = useState({ content: null, total: 0, page: 1 });
  const [openMsg, setOpenMsg] = useState(null);

  const load = async () => {
    try {
      const { data: res } = await axios.get('/api/order-alert');
      setInfo(res.data);
      setOn(Boolean(res.data?.new_order_on));
      setPhones(res.data?.phones?.length ? res.data.phones.map(번호보기) : ['']);
    } catch (e) {
      set막힘(오류글(e, '새 주문 알림 설정을 불러오지 못했습니다. 화면을 새로고침해 주세요.'));
    }
  };
  const loadLogs = async (page = 1) => {
    try {
      const { data: res } = await axios.get('/api/order-alert/logs', { params: { page, page_size: 쪽크기 } });
      setLogs({ content: res.data?.content || [], total: Number(res.data?.total) || 0, page });
      setOpenMsg(null);
    } catch (e) {
      setLogs((v) => ({ ...v, content: v.content || [] }));
    }
  };
  useEffect(() => { load(); loadLogs(1); }, []);

  const 넣은번호 = phones.map(숫자만).filter(Boolean);
  const 바뀜 = Boolean(info) && (on !== Boolean(info.new_order_on) || 넣은번호.join(',') !== (info.phones || []).join(','));
  const 최대 = Number(info?.max_phones) || 3;

  const 저장 = async () => {
    if (saving) return;
    if (on && !넣은번호.length) { toast.error('켜려면 받을 번호를 하나 이상 넣어 주세요.'); return; }
    setSaving(true);
    try {
      const { data: res } = await axios.put('/api/order-alert', { new_order_on: on, phones: 넣은번호 });
      const 저장됨 = res?.data?.phones || 넣은번호;
      setInfo((v) => ({ ...v, new_order_on: on, phones: 저장됨 }));
      setPhones(저장됨.length ? 저장됨.map(번호보기) : ['']);
      toast.success(on ? '저장했습니다. 새 주문이 들어오면 문자로 알려 드립니다.' : '저장했습니다. 새 주문 알림이 꺼져 있습니다.');
    } catch (e) {
      toast.error(오류글(e, '저장하지 못했습니다.'));
    } finally {
      setSaving(false);
    }
  };

  const 시험보내기 = async () => {
    if (testing) return;
    setTesting(true);
    try {
      const { data: res } = await axios.post('/api/order-alert/test');
      toast.success(res?.message || '시험 문자를 보냈습니다.');
    } catch (e) {
      toast.error(오류글(e, '보내지 못했습니다.'));
    } finally {
      setTesting(false);
      setTestOpen(false);
      loadLogs(1);
    }
  };

  const 쪽수 = Math.ceil(logs.total / 쪽크기);

  return (
    <Container maxWidth="md">
      <Stack spacing={2.5}>
        <Box>
          <Typography variant="h5">새 주문 알림</Typography>
          <Typography variant="body2" sx={{ color: 'text.secondary', mt: 0.5 }}>
            손님이 결제를 마치면 아래 휴대폰으로 문자를 보내 드립니다.{링크결제몰인가(themeDnsData) && ' 「결제 링크 보내기」로 보낸 링크가 결제됐을 때도 알려 드립니다.'}
          </Typography>
        </Box>

        {막힘 && <Alert severity="warning">{막힘}</Alert>}
        {info && !info.ready && <Alert severity="warning">지금은 문자를 보낼 수 없습니다. 본사(SHOPGO)에 문의해 주세요.</Alert>}

        {info && (
          <Card sx={{ p: 3 }}>
            <Stack spacing={2.5}>
              <FormControlLabel
                control={<Switch checked={on} disabled={saving} onChange={(e) => setOn(e.target.checked)} />}
                label={<Typography variant="subtitle1">{on ? '새 주문 알림 켜짐' : '새 주문 알림 꺼짐'}</Typography>}
              />
              <Box>
                <Typography variant="subtitle2">받을 휴대폰 번호</Typography>
                <Typography variant="body2" sx={{ color: 'text.secondary', mb: 1.5 }}>
                  {최대}개까지 넣을 수 있고, 넣은 번호 모두에 같은 문자가 갑니다.
                </Typography>
                <Stack spacing={1.5} sx={{ maxWidth: 360 }}>
                  {phones.map((p, i) => (
                    <Stack key={i} direction="row" spacing={1} alignItems="center">
                      <TextField
                        size="small" fullWidth label={`번호 ${i + 1}`} placeholder="010-1234-5678" value={p}
                        inputProps={{ inputMode: 'tel', maxLength: 13 }}
                        onChange={(e) => setPhones((v) => v.map((x, j) => (j === i ? e.target.value : x)))}
                        onBlur={() => setPhones((v) => v.map((x, j) => (j === i ? 번호보기(x) : x)))}
                      />
                      {(phones.length > 1 || p) && (
                        <Button size="small" color="inherit" sx={{ flexShrink: 0 }}
                          onClick={() => setPhones((v) => (v.length > 1 ? v.filter((_, j) => j !== i) : ['']))}>빼기</Button>
                      )}
                    </Stack>
                  ))}
                  {phones.length < 최대 && (
                    <Button size="small" variant="outlined" sx={{ alignSelf: 'flex-start' }} onClick={() => setPhones((v) => [...v, ''])}>번호 추가</Button>
                  )}
                </Stack>
              </Box>
              <Stack direction="row" spacing={1} alignItems="center" useFlexGap flexWrap="wrap">
                <Button variant="contained" onClick={저장} disabled={saving || !바뀜}>{saving ? '저장 중' : '저장'}</Button>
                <Button variant="outlined" onClick={() => setTestOpen(true)} disabled={!info.ready || 바뀜 || !info.phones?.length}>시험 문자 보내기</Button>
                {바뀜 && <Typography variant="body2" sx={{ color: 'warning.dark' }}>바꾼 내용은 「저장」을 눌러야 적용됩니다.</Typography>}
              </Stack>
            </Stack>
          </Card>
        )}

        {info && (
          <Card sx={{ p: 3 }}>
            <Typography variant="subtitle1">받게 될 문자</Typography>
            <Box sx={{ mt: 1.5, p: 2, borderRadius: 1, bgcolor: 'grey.100', whiteSpace: 'pre-wrap', wordBreak: 'break-all', fontSize: 14, lineHeight: 1.7, maxWidth: 420 }}>
              {info.sample || ''}
            </Box>
            <Typography variant="body2" sx={{ color: 'text.secondary', mt: 1.5 }}>
              건수는 아직 처리하지 않은 주문 수입니다. 왼쪽 메뉴의 「결제완료」「취소요청」 옆 숫자와 같습니다.
            </Typography>
          </Card>
        )}

        {info && (
          <Card>
            <Stack direction="row" justifyContent="space-between" alignItems="baseline" useFlexGap flexWrap="wrap" sx={{ p: 3, pb: 1.5 }}>
              <Typography variant="subtitle1">보낸 기록</Typography>
              <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                이번 달 주문 {Number(info.month_orders || 0).toLocaleString()}건, 문자 {Number(info.month_sent || 0).toLocaleString()}통
              </Typography>
            </Stack>
            <TableContainer sx={{ overflowX: 'auto' }}>
              <Table size="small" sx={{ minWidth: 620 }}>
                <TableHead>
                  <TableRow sx={{ '& th': { whiteSpace: 'nowrap' } }}>
                    <TableCell>시각</TableCell>
                    <TableCell>종류</TableCell>
                    <TableCell>주문번호</TableCell>
                    <TableCell align="right">받은 번호</TableCell>
                    <TableCell>결과</TableCell>
                    <TableCell align="right">내용</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {!logs.content?.length && (
                    <TableRow>
                      <TableCell colSpan={6} align="center" sx={{ py: 4, color: 'text.secondary' }}>
                        {logs.content ? '아직 보낸 문자가 없습니다.' : '불러오는 중입니다.'}
                      </TableCell>
                    </TableRow>
                  )}
                  {(logs.content || []).map((r) => (
                    <Fragment key={r.id}>
                      <TableRow>
                        <TableCell sx={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{시각(r.created_at)}</TableCell>
                        <TableCell sx={{ whiteSpace: 'nowrap' }}>{종류글[r.kind] || r.kind}</TableCell>
                        <TableCell sx={{ fontVariantNumeric: 'tabular-nums' }}>{r.ord_num || '-'}</TableCell>
                        <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>{String(r.receivers || '').split(',').filter(Boolean).length}개</TableCell>
                        <TableCell>
                          <Chip size="small" label={(상태칩[r.status] || [r.status])[0]} color={(상태칩[r.status] || [])[1] || 'default'} variant="outlined" />
                        </TableCell>
                        <TableCell align="right">
                          <Button size="small" onClick={() => setOpenMsg((v) => (v === r.id ? null : r.id))}>{openMsg === r.id ? '접기' : '보기'}</Button>
                        </TableCell>
                      </TableRow>
                      {openMsg === r.id && (
                        <TableRow>
                          <TableCell colSpan={6}>
                            <Box sx={{ p: 1.5, borderRadius: 1, bgcolor: 'grey.100', whiteSpace: 'pre-wrap', wordBreak: 'break-all', fontSize: 13, lineHeight: 1.7 }}>{r.message}</Box>
                            <Typography variant="caption" component="div" sx={{ color: 'text.secondary', mt: 0.5 }}>
                              받은 번호: {String(r.receivers || '').split(',').filter(Boolean).map(번호보기).join(', ')}
                            </Typography>
                            {r.status === 'failed' && r.result_msg && (
                              <Typography variant="caption" component="div" sx={{ color: 'error.main' }}>실패 이유: {r.result_msg}</Typography>
                            )}
                          </TableCell>
                        </TableRow>
                      )}
                    </Fragment>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
            {쪽수 > 1 && (
              <Stack alignItems="center" sx={{ py: 2 }}>
                <Pagination size="small" count={쪽수} page={Number(logs.page) || 1} onChange={(_, p) => loadLogs(p)} />
              </Stack>
            )}
          </Card>
        )}
      </Stack>

      <Dialog open={testOpen} onClose={() => !testing && setTestOpen(false)} fullWidth maxWidth="xs">
        <DialogTitle>시험 문자를 보낼까요?</DialogTitle>
        <DialogContent>
          <Typography variant="body2">저장된 번호로 문자가 실제로 갑니다.</Typography>
          <Box sx={{ mt: 1.5 }}>
            {(info?.phones || []).map((p) => <Typography key={p} variant="body2" sx={{ fontVariantNumeric: 'tabular-nums' }}>{번호보기(p)}</Typography>)}
          </Box>
        </DialogContent>
        <DialogActions sx={{ p: 2 }}>
          <Button onClick={() => setTestOpen(false)} disabled={testing}>닫기</Button>
          <Button variant="contained" onClick={시험보내기} disabled={testing}>{testing ? '보내는 중' : '보내기'}</Button>
        </DialogActions>
      </Dialog>
    </Container>
  );
};

OrderAlertPage.getLayout = (page) => <ManagerLayout>{page}</ManagerLayout>;

export default OrderAlertPage;
