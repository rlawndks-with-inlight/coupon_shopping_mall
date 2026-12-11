import { Fragment, useEffect, useState } from "react";
import {
  Alert, Box, Button, Card, Chip, Container, Dialog, DialogActions, DialogContent, DialogTitle,
  Stack, Switch, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Typography,
} from "@mui/material";
import axios from "axios";
import toast from "react-hot-toast";
import ManagerLayout from "src/layouts/manager/ManagerLayout";

// 가맹점 새 주문 알림톡 — 본사(마스터) 화면 전용(2026-12-11 사장님: "지금 만들어 둬, 본사만 켤 수 있게").
//   결제가 완료되면 몰이 정한 휴대폰으로 카카오 알림톡(보내자)을 보낸다. 서버: utils.js/alimtalk.js, controllers/alimtalk.controller.js
//   과금 방식(충전형·정산형)이 정해지기 전이라 가맹점 관리자에게는 이 화면이 없다. 메뉴는 본사 목록(config-navigation)에만 있다.
//   권한은 서버가 본다 — 본사 사이트 + 본사 관리자(레벨 40 이상)가 아니면 API 가 막는다.

const 번호보기 = (n) => {
  const d = String(n ?? '').replace(/[^0-9]/g, '');
  if (d.length === 11) return `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`;
  return d;
};
const 시각 = (v) => String(v ?? '').replace('T', ' ').slice(0, 16);
const 상태칩 = { sent: ['보냄', 'success'], failed: ['실패', 'error'], pending: ['보내는 중', 'default'] };
const 종류글 = { new_order: '새 주문', test: '시험 발송' };
const 오류글 = (e, 기본) => e?.response?.data?.message || 기본;

const AlimtalkPage = () => {
  const [info, setInfo] = useState(null); // { ready, missing, table_ready, sample, max_phones, merchants }
  const [loading, setLoading] = useState(false);
  const [edit, setEdit] = useState(null); // { brand, phones: [], turnOn }
  const [saving, setSaving] = useState(false);
  const [onConfirm, setOnConfirm] = useState(null); // 켜기 확인 창
  const [testTarget, setTestTarget] = useState(null);
  const [testing, setTesting] = useState(false);
  const [logs, setLogs] = useState(null); // { brand, rows, total }
  const [openMsg, setOpenMsg] = useState(null);
  const [showSample, setShowSample] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const { data: res } = await axios.get('/api/alimtalk/merchants');
      if (res?.result === 100) setInfo(res.data);
    } catch (e) {
      toast.error(오류글(e, '알림톡 설정을 불러오지 못했습니다.'));
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { load(); }, []);

  const 저장 = async (brand, { new_order_on, phones }) => {
    setSaving(true);
    try {
      const { data: res } = await axios.put(`/api/alimtalk/settings/${brand.id}`, { new_order_on, phones });
      if (res?.result === 100) {
        toast.success(new_order_on ? `${brand.name}: 새 주문 알림을 켰습니다.` : `${brand.name}: 저장했습니다.`);
        await load();
        return true;
      }
      toast.error(res?.message || '저장하지 못했습니다.');
    } catch (e) {
      toast.error(오류글(e, '저장하지 못했습니다.'));
    } finally {
      setSaving(false);
    }
    return false;
  };

  // 스위치: 끄기는 바로, 켜기는 확인 창(번호가 없으면 번호 넣는 창부터)
  const 스위치 = (m, 켜기) => {
    if (!켜기) { 저장(m, { new_order_on: false, phones: m.phones }); return; }
    if (!m.phones?.length) { setEdit({ brand: m, phones: [''], turnOn: true }); return; }
    setOnConfirm(m);
  };

  const 번호창열기 = (m) => setEdit({ brand: m, phones: m.phones?.length ? m.phones.map(번호보기) : [''], turnOn: false });
  const 번호저장 = async () => {
    const phones = edit.phones.map((p) => p.trim()).filter(Boolean);
    const on = edit.turnOn ? true : Boolean(edit.brand.new_order_on);
    if (on && !phones.length) { toast.error('켜려면 받을 번호를 하나 이상 넣어 주세요.'); return; }
    if (await 저장(edit.brand, { new_order_on: on, phones })) setEdit(null);
  };

  const 시험보내기 = async () => {
    if (!testTarget || testing) return;
    setTesting(true);
    try {
      const { data: res } = await axios.post(`/api/alimtalk/test/${testTarget.id}`);
      if (res?.result === 100) toast.success(res?.message || '보냈습니다.');
      else toast.error(res?.message || '보내지 못했습니다.');
      setTestTarget(null);
      await load();
    } catch (e) {
      toast.error(오류글(e, '보내지 못했습니다.'));
    } finally {
      setTesting(false);
    }
  };

  const 기록열기 = async (m) => {
    setLogs({ brand: m, rows: null, total: 0 });
    setOpenMsg(null);
    try {
      const { data: res } = await axios.get('/api/alimtalk/logs', { params: { brand_id: m.id, page_size: 30 } });
      if (res?.result === 100) setLogs({ brand: m, rows: res.data?.content || [], total: res.data?.total || 0 });
    } catch (e) {
      toast.error(오류글(e, '기록을 불러오지 못했습니다.'));
      setLogs({ brand: m, rows: [], total: 0 });
    }
  };

  const 몰들 = info?.merchants || [];
  const 켠몰 = 몰들.filter((m) => m.new_order_on).length;
  const 최대 = Number(info?.max_phones) || 3;

  return (
    <Container maxWidth="xl">
      <Stack spacing={2.5}>
        <Box>
          <Typography variant="h5">새 주문 알림톡</Typography>
          <Typography variant="body2" sx={{ color: 'text.secondary', mt: 0.5 }}>
            결제가 완료된 주문마다 몰이 정한 휴대폰으로 카카오 알림톡을 보냅니다. 지금은 본사만 켜고 끌 수 있고, 몰마다 받을 번호는 {최대}개까지 넣을 수 있습니다.
          </Typography>
        </Box>

        {info && info.table_ready === false && (
          <Alert severity="error">알림톡 테이블이 아직 없습니다. 마이그레이션(2026-12-11_alimtalk)을 먼저 적용해야 저장할 수 있습니다.</Alert>
        )}
        {info && (info.ready
          ? <Alert severity="success">보낼 준비가 됐습니다. 켜 둔 몰에 결제가 완료되면 바로 알림톡이 나갑니다.</Alert>
          : (
            <Alert severity="warning">
              아직 보낼 수 없습니다. 빠진 것: {(info.missing || []).join(', ')}.
              <br />켜 두어도 알림톡은 나가지 않고 기록도 남지 않습니다. 빠진 값이 서버에 들어가는 때부터 보냅니다.
            </Alert>
          ))}

        <Card sx={{ p: 2 }}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} justifyContent="space-between" alignItems={{ sm: 'center' }}>
            <Typography variant="subtitle1">
              켠 몰 {켠몰}곳 / 전체 {몰들.length}곳
            </Typography>
            <Button size="small" variant="outlined" onClick={() => setShowSample((v) => !v)}>
              {showSample ? '보낼 글 접기' : '보낼 글 보기'}
            </Button>
          </Stack>
          {showSample && (
            <Box sx={{ mt: 1.5, p: 2, borderRadius: 1, bgcolor: 'grey.100', whiteSpace: 'pre-wrap', fontSize: 14, lineHeight: 1.7, maxWidth: 460 }}>
              {info?.sample || ''}
            </Box>
          )}
        </Card>

        <Card>
          <TableContainer sx={{ overflowX: 'auto' }}>
            <Table size="small" sx={{ minWidth: 900 }}>
              <TableHead>
                <TableRow sx={{ '& th': { whiteSpace: 'nowrap' } }}>
                  <TableCell>몰</TableCell>
                  <TableCell align="center">새 주문 알림</TableCell>
                  <TableCell>받을 번호</TableCell>
                  <TableCell align="right">이번 달 보냄</TableCell>
                  <TableCell>마지막 기록</TableCell>
                  <TableCell align="right">관리</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {!몰들.length && (
                  <TableRow>
                    <TableCell colSpan={6} align="center" sx={{ py: 5, color: 'text.secondary' }}>
                      {loading ? '불러오는 중입니다.' : '본사 아래 몰이 없습니다.'}
                    </TableCell>
                  </TableRow>
                )}
                {몰들.map((m) => (
                  <TableRow key={m.id} hover>
                    <TableCell>
                      <Typography variant="subtitle2">{m.name}</Typography>
                      <Typography variant="caption" sx={{ color: 'text.secondary' }}>{m.dns}</Typography>
                    </TableCell>
                    <TableCell align="center">
                      <Switch checked={Boolean(m.new_order_on)} disabled={saving} onChange={(e) => 스위치(m, e.target.checked)} inputProps={{ 'aria-label': `${m.name} 새 주문 알림` }} />
                    </TableCell>
                    <TableCell>
                      {m.phones?.length
                        ? <Stack spacing={0.25}>{m.phones.map((p) => <Typography key={p} variant="body2" sx={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{번호보기(p)}</Typography>)}</Stack>
                        : <Typography variant="body2" sx={{ color: 'text.disabled' }}>없음</Typography>}
                    </TableCell>
                    <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                      {m.month_orders ? `주문 ${m.month_orders}건 · ${m.month_sent}통` : '-'}
                    </TableCell>
                    <TableCell>
                      {m.last ? (
                        <Stack spacing={0.5} alignItems="flex-start">
                          <Chip size="small" label={(상태칩[m.last.status] || [m.last.status])[0]} color={(상태칩[m.last.status] || [])[1] || 'default'} variant="outlined" />
                          <Typography variant="caption" sx={{ color: 'text.secondary', whiteSpace: 'nowrap' }}>
                            {종류글[m.last.kind] || m.last.kind} · {시각(m.last.created_at)}
                          </Typography>
                        </Stack>
                      ) : <Typography variant="body2" sx={{ color: 'text.disabled' }}>-</Typography>}
                    </TableCell>
                    <TableCell align="right">
                      <Stack direction="row" spacing={1} justifyContent="flex-end" sx={{ '& button': { whiteSpace: 'nowrap', flexShrink: 0 } }}>
                        <Button size="small" variant="outlined" onClick={() => 번호창열기(m)}>번호 수정</Button>
                        <Button size="small" variant="outlined" disabled={!info?.ready || !m.phones?.length} onClick={() => setTestTarget(m)}>시험 발송</Button>
                        <Button size="small" onClick={() => 기록열기(m)}>기록</Button>
                      </Stack>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        </Card>
      </Stack>

      {/* 받을 번호 */}
      <Dialog open={Boolean(edit)} onClose={() => !saving && setEdit(null)} fullWidth maxWidth="xs">
        {edit && (
          <>
            <DialogTitle>{edit.brand.name} 받을 번호</DialogTitle>
            <DialogContent>
              <Typography variant="body2" sx={{ color: 'text.secondary', mb: 2 }}>
                카카오톡을 쓰는 휴대폰 번호를 넣어 주세요. {최대}개까지 넣을 수 있고, 넣은 번호 모두에게 같은 알림이 갑니다.
                {edit.turnOn ? ' 저장하면 새 주문 알림이 켜집니다.' : ''}
              </Typography>
              <Stack spacing={1.5}>
                {edit.phones.map((p, i) => (
                  <Stack key={i} direction="row" spacing={1} alignItems="center">
                    <TextField
                      size="small" fullWidth label={`번호 ${i + 1}`} placeholder="010-1234-5678" value={p}
                      inputProps={{ inputMode: 'tel', maxLength: 13 }}
                      onChange={(e) => setEdit((v) => ({ ...v, phones: v.phones.map((x, j) => (j === i ? e.target.value : x)) }))}
                    />
                    <Button size="small" color="inherit" onClick={() => setEdit((v) => ({ ...v, phones: v.phones.filter((_, j) => j !== i) }))}>빼기</Button>
                  </Stack>
                ))}
                {edit.phones.length < 최대 && (
                  <Button size="small" variant="outlined" onClick={() => setEdit((v) => ({ ...v, phones: [...v.phones, ''] }))}>번호 더하기</Button>
                )}
              </Stack>
            </DialogContent>
            <DialogActions sx={{ p: 2 }}>
              <Button onClick={() => setEdit(null)} disabled={saving}>닫기</Button>
              <Button variant="contained" onClick={번호저장} disabled={saving}>{edit.turnOn ? '저장하고 켜기' : '저장'}</Button>
            </DialogActions>
          </>
        )}
      </Dialog>

      {/* 켜기 확인 */}
      <Dialog open={Boolean(onConfirm)} onClose={() => !saving && setOnConfirm(null)} fullWidth maxWidth="xs">
        {onConfirm && (
          <>
            <DialogTitle>{onConfirm.name} 새 주문 알림 켜기</DialogTitle>
            <DialogContent>
              <Typography variant="body2">
                이 몰에 결제가 완료될 때마다 아래 번호로 알림톡이 나갑니다. 번호 하나에 한 통씩 비용이 듭니다.
              </Typography>
              <Box sx={{ mt: 1.5 }}>
                {onConfirm.phones.map((p) => <Typography key={p} variant="body2" sx={{ fontVariantNumeric: 'tabular-nums' }}>{번호보기(p)}</Typography>)}
              </Box>
              {!info?.ready && (
                <Typography variant="body2" sx={{ color: 'warning.main', mt: 1.5 }}>
                  지금은 빠진 값이 있어 켜 두어도 나가지 않습니다.
                </Typography>
              )}
            </DialogContent>
            <DialogActions sx={{ p: 2 }}>
              <Button onClick={() => setOnConfirm(null)} disabled={saving}>닫기</Button>
              <Button variant="contained" disabled={saving}
                onClick={async () => { if (await 저장(onConfirm, { new_order_on: true, phones: onConfirm.phones })) setOnConfirm(null); }}>
                켜기
              </Button>
            </DialogActions>
          </>
        )}
      </Dialog>

      {/* 시험 발송 확인 */}
      <Dialog open={Boolean(testTarget)} onClose={() => !testing && setTestTarget(null)} fullWidth maxWidth="xs">
        {testTarget && (
          <>
            <DialogTitle>{testTarget.name} 시험 발송</DialogTitle>
            <DialogContent>
              <Typography variant="body2">
                저장된 번호 {testTarget.phones.length}개로 시험 알림톡을 보냅니다. 실제로 나가는 알림이라 비용이 듭니다.
                주문번호 칸에는 「시험 발송」이라고 들어갑니다.
              </Typography>
            </DialogContent>
            <DialogActions sx={{ p: 2 }}>
              <Button onClick={() => setTestTarget(null)} disabled={testing}>닫기</Button>
              <Button variant="contained" onClick={시험보내기} disabled={testing}>{testing ? '보내는 중' : '보내기'}</Button>
            </DialogActions>
          </>
        )}
      </Dialog>

      {/* 보낸 기록 */}
      <Dialog open={Boolean(logs)} onClose={() => setLogs(null)} fullWidth maxWidth="md">
        {logs && (
          <>
            <DialogTitle>{logs.brand.name} 보낸 기록{logs.total ? ` (${logs.total}건)` : ''}</DialogTitle>
            <DialogContent>
              {logs.rows === null && <Typography variant="body2" sx={{ color: 'text.secondary', py: 3 }}>불러오는 중입니다.</Typography>}
              {logs.rows?.length === 0 && <Typography variant="body2" sx={{ color: 'text.secondary', py: 3 }}>아직 보낸 기록이 없습니다.</Typography>}
              {logs.rows?.length > 0 && (
                <TableContainer sx={{ overflowX: 'auto' }}>
                  <Table size="small" sx={{ minWidth: 640 }}>
                    <TableHead>
                      <TableRow>
                        <TableCell>시각</TableCell>
                        <TableCell>종류</TableCell>
                        <TableCell>주문번호</TableCell>
                        <TableCell align="right">받은 번호</TableCell>
                        <TableCell>결과</TableCell>
                        <TableCell align="right">글</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {logs.rows.map((r) => (
                        <Fragment key={r.id}>
                          <TableRow>
                            <TableCell sx={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{시각(r.created_at)}</TableCell>
                            <TableCell>{종류글[r.kind] || r.kind}</TableCell>
                            <TableCell sx={{ fontVariantNumeric: 'tabular-nums' }}>{r.kind === 'new_order' ? (r.ord_num || r.ref) : '-'}</TableCell>
                            <TableCell align="right">{r.recv_count}개</TableCell>
                            <TableCell>
                              <Stack direction="row" spacing={1} alignItems="center">
                                <Chip size="small" label={(상태칩[r.status] || [r.status])[0]} color={(상태칩[r.status] || [])[1] || 'default'} variant="outlined" />
                                {r.status === 'failed' && <Typography variant="caption" sx={{ color: 'text.secondary' }}>{[r.result_code, r.result_msg].filter((x) => x !== null && x !== '').join(' ')}</Typography>}
                              </Stack>
                            </TableCell>
                            <TableCell align="right">
                              <Button size="small" onClick={() => setOpenMsg((v) => (v === r.id ? null : r.id))}>{openMsg === r.id ? '접기' : '보기'}</Button>
                            </TableCell>
                          </TableRow>
                          {openMsg === r.id && (
                            <TableRow>
                              <TableCell colSpan={6}>
                                <Box sx={{ p: 1.5, borderRadius: 1, bgcolor: 'grey.100', whiteSpace: 'pre-wrap', fontSize: 13, lineHeight: 1.7 }}>{r.message}</Box>
                                <Typography variant="caption" sx={{ color: 'text.secondary' }}>받은 번호: {String(r.receivers || '').split(',').filter(Boolean).map(번호보기).join(', ')}</Typography>
                              </TableCell>
                            </TableRow>
                          )}
                        </Fragment>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              )}
            </DialogContent>
            <DialogActions sx={{ p: 2 }}>
              <Button onClick={() => setLogs(null)}>닫기</Button>
            </DialogActions>
          </>
        )}
      </Dialog>
    </Container>
  );
};

AlimtalkPage.getLayout = (page) => <ManagerLayout>{page}</ManagerLayout>;

export default AlimtalkPage;
