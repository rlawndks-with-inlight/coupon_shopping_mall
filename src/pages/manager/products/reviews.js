import { Box, Button, Card, Checkbox, Chip, Dialog, DialogActions, DialogContent, DialogTitle, FormControl, FormControlLabel, IconButton, InputLabel, MenuItem, Rating, Select, Stack, TextField, Tooltip, Typography } from "@mui/material";
import { useEffect, useState } from "react";
import { Icon } from "@iconify/react";
import { useRouter } from "next/router";
import { toast } from "react-hot-toast";
import ManagerLayout from "src/layouts/manager/ManagerLayout";
import ManagerTable from "src/views/manager/mui/table/ManagerTable";
import { apiManager } from "src/utils/api";
import { useSettingsContext } from "src/components/settings";
import { PATH_MANAGER } from "src/data/manager-data";
import { dateOnly, REVIEW_HIDE_REASONS } from "src/utils/review";
import { 고객센터번호표시 } from "src/utils/cs-phone";

// 상품관리 › 후기관리 — 전 상품의 후기를 한 곳에서. 답글 · 숨김/해제 · BEST.
// 가맹점은 후기를 지우지 못한다(2026-12-02) — 지우면 사유가 남지 않아 작성자에게 그냥 사라져 보인다. 내릴 때는 숨기기(사유 선택).
// 숨길 때 작성자 연락처(주문 정보)와 보낼 문구를 보여 준다 — 문자 발송 수단이 없어 가맹점이 직접 알린다.
// 켜고 끄기·작성 규칙은 설정관리 › 기본설정 › 「후기설정」 탭. (설계 문서 §8.1)
//
// 숨김(is_hidden)과 삭제(is_delete)는 다르다: 숨김은 손님 화면·집계에서만 빠지고 여기엔 남는다.
// 주문이 전액 취소되면 시스템이 「주문 취소」 사유로 숨긴다 — 그 후기도 여기서 다시 켤 수 있다.
//
// 숨김 사유는 「후기 운영 안내」에 밝힌 기준에서만 고른다(전자상거래법 제21조의4 — 숨김도 삭제로 보고,
// 작성자에게 사유를 알려야 한다). 고른 사유는 작성자 화면에 그대로 보인다. 예전의 「기타(자유 입력)」는 없앴다.
const 추가기준 = '이 몰의 추가 숨김 기준';
const 사유목록 = (settings) => (settings?.hide_criteria ? [...REVIEW_HIDE_REASONS, 추가기준] : REVIEW_HIDE_REASONS);
const VIA_FILTERS = [['', '전체'], ['recipient', '선물받은 분']];
// 작성자에게 보낼 문구(가맹점이 복사해 문자로 보낸다). 사유·상품·고객센터 번호를 채운다.
const 알림문구 = ({ mall, product, reason, phone }) =>
  `[${mall || '쇼핑몰'}] 남겨 주신 「${product || '상품'}」 후기가 「${reason}」 사유로 숨김 처리되었습니다. `
  + `후기 운영 안내의 숨김 기준에 따른 조치이며, 이의가 있으시면 ${phone ? `고객센터(${phone})로` : '고객센터로'} 연락해 주세요.`;
const HIDE_REASONS = REVIEW_HIDE_REASONS;

const ReviewManage = () => {
  const router = useRouter();
  const { themeDnsData } = useSettingsContext();
  const [columns, setColumns] = useState([]);
  const [data, setData] = useState({ content: [], total: 0 }); // 빈 {} 면 ManagerTable 이 첫 렌더에 NaN 쪽수를 계산한다
  const [counts, setCounts] = useState({});
  const [settings, setSettings] = useState({});
  const [searchObj, setSearchObj] = useState({ page: 1, page_size: 20, s_dt: '', e_dt: '', search: '', scope: '', has_photo: 0, no_reply: 0, hidden: '', is_best: 0, via: '' });
  const [replyDlg, setReplyDlg] = useState({ open: false, row: null, text: '' });
  const [hideDlg, setHideDlg] = useState({ open: false, row: null, reason: HIDE_REASONS[0], memo: '', contact: null });
  // 숨기기 창을 열 때 작성자 연락처를 한 건만 받아 온다(목록 응답엔 연락처를 싣지 않는다).
  const openHide = async (row) => {
    setHideDlg({ open: true, row, reason: HIDE_REASONS[0], memo: '', contact: null });
    const c = await apiManager(`product-reviews/${row.id}/contact`, 'list', {});
    setHideDlg((d) => (d.row?.id === row.id ? { ...d, contact: c || { phone: '', who: '' } } : d));
  };
  const [photoDlg, setPhotoDlg] = useState({ open: false, images: [] });

  const reviewOff = themeDnsData?.setting_obj?.is_use_review !== undefined && Number(themeDnsData?.setting_obj?.is_use_review) !== 1;

  const defaultColumns = [
    {
      id: 'product', label: '상품',
      action: (row) => (
        <Stack direction="row" spacing={1} alignItems="center" sx={{ minWidth: 180 }}>
          {row?.product_img && <Box component="img" src={row.product_img} alt="" sx={{ width: 40, height: 40, borderRadius: 1, objectFit: 'cover', flexShrink: 0 }} />}
          <Typography variant="body2" sx={{ cursor: 'pointer', wordBreak: 'keep-all' }} onClick={() => router.push(`/manager/products/edit/${row?.product_id}`)}>
            {row?.product_name ?? `#${row?.product_id}`}
          </Typography>
        </Stack>
      ),
    },
    { id: 'scope', label: '별점', action: (row) => <Rating value={Number(row?.scope) || 0} precision={1} readOnly size="small" /> },
    {
      id: 'content', label: '후기',
      action: (row) => (
        <Box sx={{ minWidth: 260, maxWidth: 420 }}>
          {row?.option_text && <Typography variant="caption" sx={{ color: 'text.disabled' }}>{row.option_text}</Typography>}
          <Typography variant="body2" sx={{ whiteSpace: 'pre-line', display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{row?.content}</Typography>
          {(row?.images?.length ?? 0) > 0 && (
            <Button size="small" sx={{ p: 0, minWidth: 0, fontSize: 12 }} onClick={() => setPhotoDlg({ open: true, images: row.images })}>
              사진 {row.images.length}장
            </Button>
          )}
        </Box>
      ),
    },
    {
      id: 'writer', label: '작성자',
      action: (row) => (
        <Box sx={{ whiteSpace: 'nowrap' }}>
          <div>{row?.writer_name || '---'}</div>
          <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block' }}>{row?.user_name}</Typography>
          {/* 확인 경로 — 이의 제기·같은 주문 겹침 확인용. 손님 화면에는 「구매 확인」 하나로만 보인다. */}
          {row?.via_label && (
            <Chip size="small" variant="outlined" label={row.via_label}
              color={row.via_label === '확인 안 됨' ? 'warning' : 'default'} sx={{ mt: 0.5, height: 20, fontSize: 11 }} />
          )}
        </Box>
      ),
    },
    { id: 'ord_num', label: '주문번호', action: (row) => <span style={{ fontSize: 12 }}>{row?.ord_num ?? '---'}</span> },
    { id: 'created_at', label: '작성일', action: (row) => dateOnly(row?.created_at) },
    {
      id: 'reply', label: '답글',
      action: (row) => (
        <Stack spacing={0.5} sx={{ minWidth: 120 }}>
          {row?.reply_content
            ? <Typography variant="caption" sx={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{row.reply_content}</Typography>
            : <Typography variant="caption" sx={{ color: 'text.disabled' }}>없음</Typography>}
          <Button size="small" variant="outlined" onClick={() => setReplyDlg({ open: true, row, text: row?.reply_content ?? '' })}>
            {row?.reply_content ? '답글 수정' : '답글 달기'}
          </Button>
        </Stack>
      ),
    },
    {
      id: 'status', label: '상태',
      action: (row) => (
        <Stack direction="row" flexWrap="wrap" sx={{ gap: 0.5 }}>
          {Number(row?.is_hidden) === 1
            ? <Tooltip title={row?.hidden_reason || ''}><Chip size="small" label={row?.hidden_reason === '주문 취소' ? '취소 숨김' : '숨김'} color="warning" /></Tooltip>
            : <Chip size="small" label="노출" variant="outlined" />}
          {Number(row?.is_best) === 1 && <Chip size="small" label="BEST" color="primary" />}
          {Number(row?.report_count) > 0 && <Chip size="small" label={`신고 ${row.report_count}`} color="error" />}
        </Stack>
      ),
    },
    {
      id: 'edit', label: '관리',
      action: (row) => (
        <Stack direction="row" spacing={0} sx={{ whiteSpace: 'nowrap' }}>
          <Tooltip title={Number(row?.is_best) === 1 ? 'BEST 해제' : 'BEST 지정(상품 맨 위 고정)'}>
            <span>
              <IconButton size="small" disabled={Number(row?.is_hidden) === 1} onClick={() => toggleBest(row)}>
                <Icon icon={Number(row?.is_best) === 1 ? 'material-symbols:star' : 'material-symbols:star-outline'} color={Number(row?.is_best) === 1 ? '#e8a317' : undefined} />
              </IconButton>
            </span>
          </Tooltip>
          <Tooltip title={Number(row?.is_hidden) === 1 ? '다시 보이기' : '숨기기(손님 화면·평점에서 제외)'}>
            <IconButton size="small" onClick={() => Number(row?.is_hidden) === 1 ? unhide(row) : openHide(row)}>
              <Icon icon={Number(row?.is_hidden) === 1 ? 'material-symbols:visibility-off-outline' : 'material-symbols:visibility-outline'} />
            </IconButton>
          </Tooltip>
        </Stack>
      ),
    },
  ];

  useEffect(() => { setColumns(defaultColumns); onChangePage({ ...searchObj, page: 1 }); }, []);

  const onChangePage = async (obj) => {
    setSearchObj(obj);
    setData({ ...data, content: undefined });
    const q = { ...obj };
    for (const k of ['has_photo', 'no_reply', 'is_best']) if (!q[k]) delete q[k];
    if (q.hidden === '' || q.hidden === undefined) delete q.hidden;
    if (!q.scope) delete q.scope;
    if (!q.via) delete q.via;
    const res = await apiManager('product-reviews/manage', 'list', q);
    if (res) {
      setData(res);
      setCounts(res?.counts ?? {});
      setSettings(res?.settings ?? {});
    }
  };
  const refresh = () => onChangePage(searchObj);

  const toggleBest = async (row) => {
    const ok = await apiManager(`product-reviews/${row.id}/best`, 'update', { is_best: Number(row?.is_best) === 1 ? 0 : 1 });
    if (ok) { toast.success(Number(row?.is_best) === 1 ? 'BEST 를 해제했습니다.' : 'BEST 로 지정했습니다. 상품 맨 위에 고정됩니다.'); refresh(); }
  };
  const unhide = async (row) => {
    const ok = await apiManager(`product-reviews/${row.id}/hide`, 'update', { is_hidden: 0 });
    if (ok) { toast.success('다시 보입니다.'); refresh(); }
  };
  const submitHide = async () => {
    const reason = hideDlg.reason;
    const ok = await apiManager(`product-reviews/${hideDlg.row.id}/hide`, 'update', { is_hidden: 1, hidden_reason: reason });
    if (ok) {
      toast.success(hideDlg.contact?.phone ? '숨겼습니다. 작성자에게 문자로 사유를 알려 주세요.' : '숨겼습니다. 손님 화면과 평점에서 빠지고, 작성자 화면에는 사유가 보입니다.');
      setHideDlg({ open: false, row: null, reason: HIDE_REASONS[0], memo: '', contact: null }); refresh();
    }
  };
  const submitReply = async () => {
    const ok = await apiManager(`product-reviews/${replyDlg.row.id}/reply`, 'update', { reply_content: replyDlg.text.trim() });
    if (ok) { toast.success(replyDlg.text.trim() ? '답글을 저장했습니다.' : '답글을 지웠습니다.'); setReplyDlg({ open: false, row: null, text: '' }); refresh(); }
  };

  const filter = (patch) => onChangePage({ ...searchObj, ...patch, page: 1 });

  return (
    <>
      <Stack spacing={2} sx={{ px: { xs: 1, md: 3 }, py: 2 }}>
        <Stack direction="row" alignItems="center" justifyContent="space-between" flexWrap="wrap" sx={{ gap: 1 }}>
          <Typography variant="h5">후기관리</Typography>
          <Button size="small" variant="text" onClick={() => router.push(`${PATH_MANAGER.settings.default}/${themeDnsData?.id}`)}>
            후기설정(켜기/끄기·작성 규칙) →
          </Button>
        </Stack>
        {reviewOff && (
          <Card sx={{ p: 1.5, bgcolor: 'warning.lighter' }}>
            <Typography variant="body2">지금 이 몰은 후기 기능이 <b>꺼져</b> 있습니다. 손님 화면에 후기·별점이 보이지 않고 새로 쓸 수도 없습니다. 설정관리 › 기본설정 › 「후기설정」 탭에서 켜 주세요.</Typography>
          </Card>
        )}
        {(counts?.no_reply > 0 || counts?.hidden > 0 || counts?.reported > 0) && (
          <Stack direction="row" flexWrap="wrap" sx={{ gap: 1 }}>
            {counts?.no_reply > 0 && <Chip label={`답글 없음 ${counts.no_reply}`} onClick={() => filter({ no_reply: 1, hidden: '' })} variant={searchObj.no_reply ? 'filled' : 'outlined'} />}
            {counts?.hidden > 0 && <Chip label={`숨김 ${counts.hidden}`} onClick={() => filter({ hidden: 1, no_reply: 0 })} variant={String(searchObj.hidden) === '1' ? 'filled' : 'outlined'} color="warning" />}
            {counts?.reported > 0 && <Chip label={`신고 ${counts.reported}`} color="error" />}
          </Stack>
        )}
        <Card sx={{ p: 1.5 }}>
          <Stack direction="row" alignItems="center" flexWrap="wrap" sx={{ gap: 1.5 }}>
            <FormControl size="small" sx={{ minWidth: 120 }}>
              <InputLabel>별점</InputLabel>
              <Select label="별점" value={searchObj.scope} onChange={(e) => filter({ scope: e.target.value })}>
                <MenuItem value="">전체</MenuItem>
                {[5, 4, 3, 2, 1].map((s) => <MenuItem key={s} value={s}>{s}점</MenuItem>)}
              </Select>
            </FormControl>
            <FormControl size="small" sx={{ minWidth: 120 }}>
              <InputLabel>노출</InputLabel>
              <Select label="노출" value={searchObj.hidden} onChange={(e) => filter({ hidden: e.target.value })}>
                <MenuItem value="">전체</MenuItem>
                <MenuItem value={0}>노출 중</MenuItem>
                <MenuItem value={1}>숨김</MenuItem>
              </Select>
            </FormControl>
            <FormControl size="small" sx={{ minWidth: 140 }}>
              <InputLabel>확인 경로</InputLabel>
              <Select label="확인 경로" value={searchObj.via} onChange={(e) => filter({ via: e.target.value })}>
                {VIA_FILTERS.map(([v, l]) => <MenuItem key={v || 'all'} value={v}>{l}</MenuItem>)}
              </Select>
            </FormControl>
            <FormControlLabel control={<Checkbox size="small" checked={!!searchObj.has_photo} onChange={(e) => filter({ has_photo: e.target.checked ? 1 : 0 })} />} label="사진 있음" />
            <FormControlLabel control={<Checkbox size="small" checked={!!searchObj.no_reply} onChange={(e) => filter({ no_reply: e.target.checked ? 1 : 0 })} />} label="답글 없음" />
            <FormControlLabel control={<Checkbox size="small" checked={!!searchObj.is_best} onChange={(e) => filter({ is_best: e.target.checked ? 1 : 0 })} />} label="BEST 만" />
          </Stack>
        </Card>
        <Card>
          <ManagerTable data={data} columns={columns} searchObj={searchObj} onChangePage={onChangePage} />
        </Card>
      </Stack>

      <Dialog open={replyDlg.open} onClose={() => setReplyDlg({ open: false, row: null, text: '' })} fullWidth maxWidth="sm">
        <DialogTitle>판매자 답글</DialogTitle>
        <DialogContent>
          {replyDlg.row && (
            <Box sx={{ p: 1.25, mb: 2, borderRadius: 1, bgcolor: 'action.hover' }}>
              <Rating value={Number(replyDlg.row.scope) || 0} readOnly size="small" />
              <Typography variant="body2" sx={{ whiteSpace: 'pre-line' }}>{replyDlg.row.content}</Typography>
            </Box>
          )}
          <TextField autoFocus fullWidth multiline minRows={4} inputProps={{ maxLength: 1000 }} value={replyDlg.text}
            onChange={(e) => setReplyDlg((d) => ({ ...d, text: e.target.value }))}
            placeholder="손님에게 그대로 보입니다. 비우고 저장하면 답글이 지워집니다." />
        </DialogContent>
        <DialogActions>
          <Button color="inherit" variant="outlined" onClick={() => setReplyDlg({ open: false, row: null, text: '' })}>취소</Button>
          <Button variant="contained" onClick={submitReply}>저장</Button>
        </DialogActions>
      </Dialog>

      <Dialog open={hideDlg.open} onClose={() => setHideDlg({ ...hideDlg, open: false })} fullWidth maxWidth="xs">
        <DialogTitle>후기 숨기기</DialogTitle>
        <DialogContent>
          <Typography variant="body2" sx={{ mb: 1, color: 'text.secondary' }}>손님 화면과 평점에서 빠집니다. 지워지지는 않으며 여기서 다시 보이게 할 수 있습니다.</Typography>
          <Typography variant="body2" sx={{ mb: 2, color: 'text.secondary' }}>
            고른 사유와 고객센터 번호가 작성자 화면(상품 후기 영역·주문내역·주문조회·「후기 쓰기」 창)에 보입니다. 사유는 「후기 운영 안내」에 밝힌 기준에서만 고를 수 있고, 별점이 낮다는 이유로는 숨길 수 없습니다.
          </Typography>
          <FormControl fullWidth size="small">
            <InputLabel>사유</InputLabel>
            <Select label="사유" value={hideDlg.reason} onChange={(e) => setHideDlg((d) => ({ ...d, reason: e.target.value }))}>
              {사유목록(settings).map((r) => <MenuItem key={r} value={r}>{r}</MenuItem>)}
            </Select>
          </FormControl>
          {hideDlg.reason === 추가기준 && settings?.hide_criteria && (
            <Typography variant="caption" sx={{ display: 'block', mt: 1, color: 'text.secondary', whiteSpace: 'pre-line' }}>{settings.hide_criteria}</Typography>
          )}
          {/* 작성자에게 직접 알리기 — 숨긴 사유를 작성자에게 알려야 한다(전자상거래법 제21조의4). 자동 문자 수단이 없어 가맹점이 보낸다. */}
          <Box sx={{ mt: 2, p: 1.5, borderRadius: 1, bgcolor: 'action.hover' }}>
            <Typography variant="subtitle2" sx={{ mb: 0.5 }}>작성자에게 알리기</Typography>
            {!hideDlg.contact ? (
              <Typography variant="caption" sx={{ color: 'text.secondary' }}>연락처를 불러오는 중…</Typography>
            ) : hideDlg.contact.phone ? (
              <>
                <Typography variant="body2">{String(hideDlg.contact.phone).replace(/^(\d{3})(\d{3,4})(\d{4})$/, '$1-$2-$3')} <Typography component="span" variant="caption" sx={{ color: 'text.secondary' }}>({hideDlg.contact.who} · {hideDlg.contact.who === '회원' ? '회원 정보' : '주문 정보'})</Typography></Typography>
                <Typography variant="caption" sx={{ display: 'block', color: 'text.secondary', mt: 0.5 }}>숨긴 뒤 이 번호로 아래 문구를 문자로 보내 주세요.</Typography>
              </>
            ) : (
              <Typography variant="caption" sx={{ color: 'text.secondary' }}>연락처가 없는 후기입니다(주문과 이어지지 않은 예전 후기). 작성자 화면의 안내로만 알려집니다.</Typography>
            )}
            {hideDlg.contact?.phone && (() => {
              const 문구 = 알림문구({ mall: themeDnsData?.name, product: hideDlg.contact.product_name, reason: hideDlg.reason, phone: 고객센터번호표시(themeDnsData) });
              return (
                <Stack spacing={0.75} sx={{ mt: 1 }}>
                  <Typography variant="body2" sx={{ p: 1, borderRadius: 1, bgcolor: 'background.paper', border: '1px solid', borderColor: 'divider', whiteSpace: 'pre-line' }}>{문구}</Typography>
                  <Stack direction="row" spacing={1}>
                    <Button size="small" variant="outlined" onClick={async () => { try { await navigator.clipboard.writeText(문구); toast.success('문구를 복사했습니다.'); } catch (e) { toast.error('복사하지 못했습니다. 직접 선택해 복사해 주세요.'); } }}>문구 복사</Button>
                    <Button size="small" variant="outlined" onClick={async () => { try { await navigator.clipboard.writeText(hideDlg.contact.phone); toast.success('번호를 복사했습니다.'); } catch (e) { toast.error('복사하지 못했습니다.'); } }}>번호 복사</Button>
                  </Stack>
                </Stack>
              );
            })()}
          </Box>
        </DialogContent>
        <DialogActions>
          <Button color="inherit" variant="outlined" onClick={() => setHideDlg({ ...hideDlg, open: false })}>취소</Button>
          <Button variant="contained" color="warning" onClick={submitHide}>숨기기</Button>
        </DialogActions>
      </Dialog>

      <Dialog open={photoDlg.open} onClose={() => setPhotoDlg({ open: false, images: [] })} maxWidth="md">
        <DialogContent>
          <Stack direction="row" flexWrap="wrap" sx={{ gap: 1 }}>
            {photoDlg.images.map((u) => <Box key={u} component="img" src={u} alt="" sx={{ maxWidth: 260, maxHeight: 260, borderRadius: 1, objectFit: 'contain' }} />)}
          </Stack>
        </DialogContent>
      </Dialog>
    </>
  );
};

ReviewManage.getLayout = (page) => <ManagerLayout>{page}</ManagerLayout>;
export default ReviewManage;
