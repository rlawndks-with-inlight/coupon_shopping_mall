import PropTypes from 'prop-types';
import { useEffect, useState } from 'react';
import {
  Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Tab, Tabs, TextField, Typography,
} from '@mui/material';
import { toast } from 'react-hot-toast';
import { apiManager } from 'src/utils/api';
import { useLocales } from 'src/locales';
import { useSettingsContext } from 'src/components/settings';
import { allowsRecipient, reviewSettings } from 'src/utils/review';
import PasswordField from 'src/components/elements/PasswordField';

// 「구매 확인하기」 — 누구나 쓰기(③)로 주문 없이 쓴 내 후기를 나중에 이 상품을 사거나 받은 주문에 붙인다.
// 세 길 중 하나(칸 이름은 「후기 쓰기」 창과 같다): 회원 주문 / 비회원(전화번호+주문 비밀번호) / 선물받은 분(송장번호+받은 분 휴대폰).
// 붙일 수 있는 주문 줄은 서버가 고른다(받은 뒤·기한 안·취소 아님·그 줄에 다른 후기 없음).

ReviewVerifyDialog.propTypes = { open: PropTypes.bool, onClose: PropTypes.func, review: PropTypes.object, onDone: PropTypes.func };
export default function ReviewVerifyDialog({ open, onClose, review, onDone }) {
  const { translate } = useLocales();
  const { themeDnsData } = useSettingsContext();
  const settings = reviewSettings(themeDnsData);
  const methods = [['member', '회원']];
  if (settings.allow_guest) methods.push(['guest', '비회원']);
  if (allowsRecipient(settings)) methods.push(['recipient', '선물받은 분']);
  const [method, setMethod] = useState('member');
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setMethod('member'); setA(''); setB(''); setBusy(false); } }, [open]);

  const submit = async () => {
    if (busy || !review?.id) return;
    const body = { method };
    if (method === 'guest') body.guest = { buyer_phone: a.trim(), password: b };
    if (method === 'recipient') body.recipient = { invoice: a.trim(), phone: b.trim() };
    setBusy(true);
    const res = await apiManager(`product-reviews/${review.id}/verify`, 'create', body);
    setBusy(false);
    if (res) { toast.success(translate('구매가 확인됐어요. 후기에 「구매 확인」이 표시됩니다.')); onDone?.(); onClose?.(); }
  };

  return (
    <Dialog open={!!open} onClose={busy ? undefined : onClose} fullWidth maxWidth="xs">
      <DialogTitle sx={{ pb: 1 }}>{translate('구매 확인하기')}</DialogTitle>
      <DialogContent>
        <Typography variant="body2" sx={{ color: 'text.secondary', mb: 1.5 }}>
          {translate('이 상품을 사거나 받은 주문을 확인하면 내 후기에 「구매 확인」이 붙고 별점 평균에 들어갑니다.')}
        </Typography>
        {methods.length > 1 && (
          <Tabs value={method} onChange={(_, v) => { setMethod(v); setA(''); setB(''); }} variant="fullWidth" sx={{ mb: 2 }}>
            {methods.map(([v, label]) => <Tab key={v} value={v} label={translate(label)} />)}
          </Tabs>
        )}
        {method === 'member' && (
          <Typography variant="body2">{translate('지금 로그인한 계정으로 이 상품을 주문한 내역을 찾아 확인합니다.')}</Typography>
        )}
        {method === 'guest' && (
          <Stack spacing={1.5}>
            <TextField size="small" label={translate('주문자 휴대폰 번호')} value={a} onChange={(e) => setA(e.target.value)} inputProps={{ inputMode: 'tel', maxLength: 20 }} />
            <PasswordField size="small" label={translate('주문 비밀번호')} value={b} onChange={(e) => setB(e.target.value)} inputProps={{ maxLength: 40 }} />
          </Stack>
        )}
        {method === 'recipient' && (
          <Stack spacing={1.5}>
            <TextField size="small" label={translate('송장번호')} value={a} onChange={(e) => setA(e.target.value)} inputProps={{ inputMode: 'numeric', maxLength: 30 }} />
            <TextField size="small" label={translate('받은 분 휴대폰 번호')} value={b} onChange={(e) => setB(e.target.value)} inputProps={{ inputMode: 'tel', maxLength: 20 }} />
          </Stack>
        )}
      </DialogContent>
      <DialogActions>
        <Button color="inherit" variant="outlined" onClick={onClose} disabled={busy}>{translate('취소')}</Button>
        <Button variant="contained" color="inherit" onClick={submit} disabled={busy}
          startIcon={busy ? <CircularProgress size={16} color="inherit" /> : null}>
          {translate('확인')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
