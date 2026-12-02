import PropTypes from 'prop-types';
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Typography } from '@mui/material';
import { useLocales } from 'src/locales';
import { reviewPolicySections } from 'src/utils/review';

// 「후기 운영 안내」 — 전자상거래법 제21조의4(2026-07-21 시행, 10-22 본격 적용):
// 후기를 게시하는 몰은 작성 권한, 게시 기간, 별점 기준과 효과, 숨김·삭제 기준, 이의 제기 방법을
// 후기 첫 화면이나 연결 화면에서 밝혀야 한다. 내용은 가맹점 「후기설정」 값으로 만든다(src/utils/review.js).
// 관리자 설정 화면의 미리보기도 같은 본문(ReviewPolicyBody)을 쓴다.

ReviewPolicyBody.propTypes = { settings: PropTypes.object, csPhone: PropTypes.string, dense: PropTypes.bool };
export function ReviewPolicyBody({ settings, csPhone, dense = false }) {
  const { translate } = useLocales();
  const rows = reviewPolicySections(settings, { csPhone });
  // part → 글: [사전 키, 값] · { raw } 가맹점이 쓴 글 · { list } 사전 키들을 쉼표로 잇고 마침표
  const 글 = (part) => {
    if (part?.raw) return part.raw;
    if (part?.list) return part.list.map((k) => translate(k)).join(', ') + '.';
    const [k, v] = part;
    return translate(k, v ?? undefined);
  };
  return (
    <Stack component="ul" spacing={dense ? 0.75 : 1} sx={{ m: 0, pl: 2.25 }}>
      {rows.map((row) => (
        <Typography key={row.label} component="li" variant="body2"
          sx={{ color: 'text.secondary', whiteSpace: 'pre-line', wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>
          <Box component="b" sx={{ color: 'text.primary', mr: 0.5 }}>{translate(row.label)}:</Box>
          {row.parts.map(글).join(' ')}
        </Typography>
      ))}
    </Stack>
  );
}

ReviewPolicyDialog.propTypes = { open: PropTypes.bool, onClose: PropTypes.func, settings: PropTypes.object, csPhone: PropTypes.string };
export default function ReviewPolicyDialog({ open, onClose, settings, csPhone }) {
  const { translate } = useLocales();
  return (
    <Dialog open={!!open} onClose={onClose} fullWidth maxWidth="sm" scroll="paper">
      <DialogTitle sx={{ pb: 1 }}>{translate('후기 운영 안내')}</DialogTitle>
      <DialogContent dividers>
        <ReviewPolicyBody settings={settings} csPhone={csPhone} />
      </DialogContent>
      <DialogActions>
        <Button variant="contained" color="inherit" onClick={onClose}>{translate('닫기')}</Button>
      </DialogActions>
    </Dialog>
  );
}
