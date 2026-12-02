import PropTypes from 'prop-types';
import { useEffect, useState } from 'react';
import {
  Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Tab, Tabs, TextField, Typography,
} from '@mui/material';
import { toast } from 'react-hot-toast';
import { apiManager } from 'src/utils/api';
import { useLocales } from 'src/locales';
import { useModal } from 'src/components/dialog/ModalProvider';
import { useSettingsContext } from 'src/components/settings';
import { useAuthContext } from 'src/layouts/manager/auth/useAuthContext';
import { allowsRecipient, reviewSettings } from 'src/utils/review';
import PasswordField from 'src/components/elements/PasswordField';
import ReviewWriteDialog from './ReviewWriteDialog';
import ReviewHiddenNotice from './ReviewHiddenNotice';

// 「후기 쓰기」를 눌렀는데 바로 쓸 주문이 없을 때 뜨는 창(2026-12-02 사장님: 버튼 하나로 합치고, 페이지 이동 없이 이 창에서 끝낸다).
//   회원        아이디·비밀번호로 이 창에서 로그인 → 이 상품을 산 주문으로 바로 쓰기(③ 누구나 몰은 주문 없이 쓰기)
//   비회원      휴대폰 번호 + 주문 비밀번호 → 이 상품 주문 줄 → 쓰기·수정·삭제(비회원 주문조회와 같은 확인)
//   선물받은 분  송장번호 + 받은 분 휴대폰 번호 → 받은 주문 줄 → 쓰기·수정·삭제(②·③ 몰만)
// 비회원·받은 분은 상품 화면에서 자기 후기를 알아볼 수 없어서, 다시 이 창에서 확인해 고치고 지운다. 숨긴 사유도 여기서 본다.

ReviewStartDialog.propTypes = {
  open: PropTypes.bool,
  onClose: PropTypes.func,
  product: PropTypes.object,
  onDone: PropTypes.func,
  onMemberWrite: PropTypes.func, // (line | null) — 회원으로 쓸 수 있게 됐을 때. null 이면 주문 없이 쓰기(③)
  accent: PropTypes.string,
  initialTab: PropTypes.string,
  note: PropTypes.string,        // 로그인한 회원이 쓸 주문이 없어 열렸을 때 그 이유
};

export default function ReviewStartDialog({ open, onClose, product, onDone, onMemberWrite, accent, initialTab, note }) {
  const { translate } = useLocales();
  const { setModal } = useModal();
  const { themeDnsData } = useSettingsContext();
  const { user, login } = useAuthContext();
  const settings = reviewSettings(themeDnsData);
  const loggedIn = user?.id > 0;
  const [tab, setTab] = useState('member');
  // 로그인한 뒤에도 회원 칸에 '쓸 주문이 없다'는 결과를 보여 줘야 하므로, 지금 회원 칸에 있으면 칸을 남긴다.
  const tabs = [];
  if (!loggedIn || tab === 'member') tabs.push(['member', '회원']);
  if (settings.allow_guest) tabs.push(['guest', '비회원']);
  if (allowsRecipient(settings)) tabs.push(['recipient', '선물받은 분']);
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [busy, setBusy] = useState(false);
  const [lines, setLines] = useState(null);
  const [memberNote, setMemberNote] = useState('');
  const [write, setWrite] = useState({ open: false, line: null, review: null });

  useEffect(() => {
    if (!open) return;
    const 칸들 = [...(loggedIn ? [] : ['member']), ...(settings.allow_guest ? ['guest'] : []), ...(allowsRecipient(settings) ? ['recipient'] : [])];
    const first = 칸들.includes(initialTab) ? initialTab : 칸들[0] ?? 'member';
    setTab(first); setA(''); setB(''); setLines(null); setMemberNote(''); setBusy(false);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const 바꾸기 = (v) => { setTab(v); setA(''); setB(''); setLines(null); setMemberNote(''); };
  const cred = tab === 'guest' ? { buyer_phone: a.trim(), password: b } : tab === 'recipient' ? { invoice: a.trim(), phone: b.trim() } : null;

  // 회원: 이 창에서 로그인 → 이 상품의 쓸 수 있는 주문 줄을 묻는다.
  const memberGo = async () => {
    if (busy) return;
    setBusy(true);
    const u = await login(a.trim(), b, false, '');
    if (!u) { setBusy(false); return; }
    const res = await apiManager('product-reviews/writable', 'list', { product_id: product?.id });
    setBusy(false);
    const ls = res?.lines ?? [];
    const line = ls.find((l) => l.state === 'writable');
    if (line) { onMemberWrite?.(line); return; }
    if (settings.scope === 'open') { onMemberWrite?.(null); return; }
    setMemberNote(ls[0]?.reason || '이 상품을 구매한 주문을 찾지 못했습니다.');
  };

  // 비회원·선물받은 분: 확인 → 이 상품의 주문 줄
  const lookup = async () => {
    if (busy) return;
    if (tab === 'guest') {
      if (cred.buyer_phone.replace(/[^0-9]/g, '').length < 9) { toast.error(translate('휴대폰 번호를 확인해 주세요.')); return; }
      if (!cred.password) { toast.error(translate('주문 비밀번호를 입력해 주세요.')); return; }
      setBusy(true);
      const res = await apiManager('product-reviews/guest/writable', 'create', { guest: cred });
      setBusy(false);
      if (!res) { setLines(null); return; }
      const mine = (res.lines ?? []).filter((l) => Number(l.product_id) === Number(product?.id));
      if (!mine.length) toast.error(translate((res.lines ?? []).length ? '이 주문에는 이 상품이 없습니다.' : '주문 정보를 확인할 수 없습니다. 전화번호와 주문 비밀번호를 다시 확인해 주세요.'));
      setLines(mine.length ? mine : null);
      return;
    }
    if (cred.invoice.replace(/[^0-9]/g, '').length < 8) { toast.error(translate('송장번호를 확인해 주세요.')); return; }
    if (cred.phone.replace(/[^0-9]/g, '').length < 9) { toast.error(translate('휴대폰 번호를 확인해 주세요.')); return; }
    setBusy(true);
    const res = await apiManager('product-reviews/recipient/writable', 'create', { product_id: product?.id, recipient: cred });
    setBusy(false);
    setLines(res ? res.lines ?? [] : null);
  };

  const remove = (review) => setModal({
    icon: 'material-symbols:delete-outline',
    title: translate('정말 삭제하시겠습니까?'),
    func: async () => {
      const ok = await apiManager(`product-reviews/${tab}/${review.id}/delete`, 'create', tab === 'guest' ? { guest: cred } : { recipient: cred });
      if (ok) { toast.success(translate('후기를 삭제했어요.')); lookup(); onDone?.(); }
    },
  });

  const lineRow = (l) => {
    let action;
    if (l.state === 'writable') {
      action = <Button variant="contained" size="small" color="inherit" onClick={() => setWrite({ open: true, line: l, review: null })}>{translate('후기 쓰기')}</Button>;
    } else if (l.review_hidden) {
      action = <ReviewHiddenNotice reason={l.review_hidden} hiddenAt={l.review_hidden_at} compact />;
    } else if (l.review) {
      const canEdit = l.review.editable_until && new Date(l.review.editable_until).getTime() > Date.now();
      action = (
        <Stack direction="row" spacing={0.5} alignItems="center">
          <Typography variant="caption" sx={{ color: 'success.main', mr: 0.5 }}>{translate('후기 작성 완료')}</Typography>
          {canEdit && <Button variant="outlined" size="small" onClick={() => setWrite({ open: true, line: l, review: l.review })}>{translate('수정')}</Button>}
          <Button variant="text" size="small" color="inherit" onClick={() => remove(l.review)}>{translate('삭제')}</Button>
        </Stack>
      );
    } else {
      action = <Typography variant="caption" sx={{ color: 'text.disabled' }}>{translate(l.reason || '지금은 후기를 쓸 수 없습니다.')}</Typography>;
    }
    return (
      <Stack key={l.order_id} spacing={0.75} sx={{ p: 1.25, borderRadius: 1.5, border: '1px solid', borderColor: 'divider' }}>
        <Stack direction="row" spacing={1.25} alignItems="center">
          {l.product_img && <Box component="img" src={l.product_img} alt="" sx={{ width: 44, height: 44, borderRadius: 1, objectFit: 'cover', flexShrink: 0 }} />}
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="subtitle2" noWrap>{l.product_name}</Typography>
            {l.option_text && <Typography variant="caption" sx={{ color: 'text.secondary' }}>{l.option_text}</Typography>}
          </Box>
        </Stack>
        <Box>{action}</Box>
      </Stack>
    );
  };

  const 안내 = {
    member: settings.scope === 'open'
      ? '회원으로 로그인하면 후기를 쓸 수 있어요. 이 상품을 산 주문이 있으면 「구매 확인」이 붙어요.'
      : '이 상품을 회원으로 구매하셨다면 로그인한 뒤 바로 쓸 수 있어요.',
    guest: '비회원으로 주문하실 때 넣은 휴대폰 번호와 주문 비밀번호로 확인해요.',
    recipient: '선물받으셨다면 상자에 붙은 송장의 송장번호와 받은 분 휴대폰 번호로 확인해요.',
  }[tab];
  const 단추 = <Button variant="outlined" color="inherit" onClick={tab === 'member' ? memberGo : lookup} disabled={busy}
    startIcon={busy ? <CircularProgress size={16} color="inherit" /> : null}>{translate(tab === 'member' ? '로그인' : '확인')}</Button>;
  const 엔터 = (e) => { if (e.key === 'Enter') (tab === 'member' ? memberGo : lookup)(); };

  return (
    <>
      <Dialog open={!!open && !write.open} onClose={busy ? undefined : onClose} fullWidth maxWidth="xs">
        <DialogTitle sx={{ pb: 1 }}>{translate('후기 쓰기')}</DialogTitle>
        <DialogContent>
          {note && (
            <Box sx={{ mb: 1.5, p: 1, borderRadius: 1, bgcolor: 'action.hover' }}>
              <Typography variant="body2">{translate(note)}</Typography>
              <Typography variant="caption" sx={{ color: 'text.secondary' }}>{translate('비회원으로 사셨거나 선물받으셨다면 아래에서 확인해 주세요.')}</Typography>
            </Box>
          )}
          {tabs.length > 1 && (
            <Tabs value={tab} onChange={(_, v) => 바꾸기(v)} variant="fullWidth" sx={{ mb: 1.5 }}>
              {tabs.map(([v, label]) => <Tab key={v} value={v} label={translate(label)} />)}
            </Tabs>
          )}
          <Typography variant="body2" sx={{ color: 'text.secondary', mb: 1.5 }}>{translate(안내)}</Typography>
          <Stack spacing={1.5}>
            {tab === 'member' && (
              <>
                <TextField size="small" label={translate('아이디')} value={a} onChange={(e) => setA(e.target.value)} autoComplete="username" />
                <PasswordField size="small" label={translate('비밀번호')} value={b} onChange={(e) => setB(e.target.value)} onKeyDown={엔터} autoComplete="current-password" />
              </>
            )}
            {tab === 'guest' && (
              <>
                <TextField size="small" label={translate('주문자 휴대폰 번호')} value={a} onChange={(e) => setA(e.target.value)} inputProps={{ inputMode: 'tel', maxLength: 20 }} />
                <PasswordField size="small" label={translate('주문 비밀번호')} value={b} onChange={(e) => setB(e.target.value)} onKeyDown={엔터} inputProps={{ maxLength: 40 }} />
              </>
            )}
            {tab === 'recipient' && (
              <>
                <TextField size="small" label={translate('송장번호')} value={a} onChange={(e) => setA(e.target.value)} inputProps={{ inputMode: 'numeric', maxLength: 30 }} />
                <TextField size="small" label={translate('받은 분 휴대폰 번호')} value={b} onChange={(e) => setB(e.target.value)} onKeyDown={엔터} inputProps={{ inputMode: 'tel', maxLength: 20 }} />
              </>
            )}
            {단추}
          </Stack>
          {tab === 'member' && memberNote && (
            <Typography variant="body2" sx={{ mt: 1.5, color: 'text.secondary' }}>{translate(memberNote)}</Typography>
          )}
          {tab !== 'member' && lines && (
            <Stack spacing={1} sx={{ mt: 2 }}>{lines.map(lineRow)}</Stack>
          )}
        </DialogContent>
        <DialogActions>
          <Button color="inherit" onClick={onClose} disabled={busy}>{translate('닫기')}</Button>
        </DialogActions>
      </Dialog>
      <ReviewWriteDialog open={write.open} line={write.line} review={write.review} accent={accent}
        guest={tab === 'guest' ? cred : undefined} recipient={tab === 'recipient' ? cred : undefined}
        onClose={() => setWrite((w) => ({ ...w, open: false }))}
        onDone={() => { lookup(); onDone?.(); }} />
    </>
  );
}
