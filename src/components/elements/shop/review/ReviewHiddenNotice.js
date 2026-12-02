import PropTypes from 'prop-types';
import { Box, Typography } from '@mui/material';
import { useLocales } from 'src/locales';
import { useSettingsContext } from 'src/components/settings';
import { 고객센터번호표시 } from 'src/utils/cs-phone';
import { dateOnly } from 'src/utils/review';

// 숨김 처리된 내 후기 안내 — 사유와 이의 제기 방법.
// 전자상거래법 제21조의4: 숨김(비공개)도 삭제로 보고, 작성자에게 알리고 이의를 제기할 기회를 줘야 한다.
// 문자·메일로 보낼 수단이 아직 없어 작성자가 자기 후기를 보는 자리(상품 후기 영역·주문내역·주문조회·「후기 쓰기」 창)에 띄운다.
// '주문 취소'로 숨겨진 것은 손님이 취소한 결과라 이의 제기 안내를 붙이지 않는다.

ReviewHiddenNotice.propTypes = { reason: PropTypes.string, hiddenAt: PropTypes.any, sx: PropTypes.object, compact: PropTypes.bool };
export default function ReviewHiddenNotice({ reason, hiddenAt, sx, compact = false }) {
  const { translate } = useLocales();
  const { themeDnsData } = useSettingsContext();
  if (!reason) return null;
  if (reason === '주문 취소') {
    return <Typography variant="caption" sx={{ color: 'text.disabled', display: 'block', ...sx }}>{translate('취소된 주문의 후기는 표시되지 않습니다.')}</Typography>;
  }
  const phone = 고객센터번호표시(themeDnsData);
  const 사유 = reason === '관리자 숨김' || reason === '숨김' ? translate('판매자 판단') : translate(reason);
  return (
    <Box sx={{ p: compact ? 0.75 : 1.25, borderRadius: 1, bgcolor: 'warning.lighter', ...sx }}>
      <Typography variant={compact ? 'caption' : 'body2'} sx={{ display: 'block', fontWeight: 600 }}>
        {translate('숨김 처리된 후기입니다.')} {translate('사유: {{reason}}', { reason: 사유 })}{hiddenAt ? ` · ${dateOnly(hiddenAt)}` : ''}
      </Typography>
      <Typography variant="caption" sx={{ display: 'block', color: 'text.secondary', mt: 0.25 }}>
        {phone
          ? translate('이의가 있으면 고객센터({{phone}})로 연락해 주세요.', { phone })
          : translate('이의가 있으면 고객센터로 연락해 주세요.')}
      </Typography>
    </Box>
  );
}
