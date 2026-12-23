import { useRouter } from 'next/router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Box, Button, Card, CardContent, Stack, TextField, Typography } from '@mui/material';
import { Icon } from '@iconify/react';
import { QRCodeCanvas } from 'qrcode.react';
import toast from 'react-hot-toast';
import styled from 'styled-components';
import { useSettingsContext } from 'src/components/settings';
import { useAuthContext } from 'src/layouts/manager/auth/useAuthContext';
import { useLocales } from 'src/locales';
import { commarNumberWithUnit, sanitizePhoneInput } from 'src/utils/function';
import { peekRetryDraft } from 'src/utils/order-draft';
import { 비회원조회주소 } from 'src/utils/guest-lookup';
import { 링크읽기, 링크저장, 링크지우기, 링크요청, 문자번호인가, 번호가림 } from 'src/utils/pay-link';

// 링크결제 기다리는 화면(2026-12-23).
//
// 손님이 QR 을 찍거나 링크를 열어(또는 다른 사람에게 보내) 결제하는 동안 이 화면이 몇 초마다 서버에 묻는다.
// 결제되면 결제 결과 화면으로 넘어간다 — 장바구니·주문서 정리는 그 화면이 한다(PayResultView).
// 이 화면을 닫아도 결제는 반영된다(서버가 1분마다 확인).
//
// 서버가 주는 state 와 화면
//   waiting·opened       링크를 보여 준다          checking  결제됨, 주문에 반영하는 중
//   (retry=true)         한 번 실패해 우리가 준 링크가 닫혔다 — 결제하던 화면에서 다시 하거나 새 링크를 받는다
//   failed·expired·closed 새 링크를 받는다          none·token 없음  이 화면에서 할 수 있는 것이 없다 → 주문조회
//   unknown              이번에는 모른다 — 화면을 그대로 두고 다음에 다시 묻는다

const Wrappers = styled.div`
  max-width: 560px;
  width: 92%;
  min-height: 70vh;
  margin: 4vh auto 8vh;
`;

const 묻는간격 = 5000;
const 느린간격 = 15000;            // 만료·실패 뒤 — 결제를 늦게 끝낸 경우만 기다린다
const 분초 = (초) => `${String(Math.floor(초 / 60)).padStart(2, '0')}:${String(초 % 60).padStart(2, '0')}`;

// 링크를 문자로 — 보낸 결과와 다시 보내기. 번호를 고쳐 다른 사람에게 보낼 수도 있다.
// 「보냈습니다」까지만 말한다. 실제로 도착했는지는 문자 회사도 알려 주지 않는다.
const 문자결과글 = {
  failed: '문자를 보내지 못했습니다. 링크를 복사해 보내 주세요.',
  unknown: '문자를 보냈는지 확인하지 못했습니다. 문자가 오지 않으면 다시 보내거나, 링크를 복사해 보내 주세요.',
  limited: '문자를 더 보낼 수 없습니다. 링크를 복사해 보내 주세요.',
  too_soon: '방금 문자를 보냈습니다. 잠시 후 다시 보내 주세요.',
  bad_phone: '휴대폰번호를 정확히 입력해 주세요.',
  closed: '결제 링크가 닫혔거나 곧 끝나서 문자를 보내지 않았습니다. 잠시 후 새 링크를 받아 주세요.',
};
const LinkSms = ({ 링크, 바꾸기, 막음 }) => {
  const { translate } = useLocales();
  const [번호, set번호] = useState(링크.문자.번호);
  const [보내는중, set보내는중] = useState(false);
  const [알림, set알림] = useState('');              // 이번에 누른 것이 안 된 이유. 앞서 보낸 결과(링크.문자)는 그대로 둔다.
  const 결과 = 링크.문자.결과;
  const 보냄 = 결과 === 'sent';
  const 안됨 = 알림 || (!보냄 && 결과);
  const 보내기 = async () => {
    if (!문자번호인가(번호)) { set알림('bad_phone'); return; }
    set보내는중(true); set알림('');
    const r = await 링크요청('sms', 링크, { url: 링크.url, sig: 링크.sig, phone: 번호 });
    set보내는중(false);
    const 새결과 = r.ok ? r.data?.result : 'failed';
    if (새결과 === 'sent' || 새결과 === 'unknown') 바꾸기({ 번호, 결과: 새결과 });
    else set알림(문자결과글[새결과] ? 새결과 : 'failed');
  };
  return (
    <Box sx={{ mt: 2, p: 2, borderRadius: 1, bgcolor: 'background.neutral' }}>
      {보냄 ? (
        <Stack direction="row" spacing={1} alignItems="flex-start">
          <Icon icon="mdi:message-check-outline" style={{ fontSize: '1.35rem', flexShrink: 0, color: '#1a8f4c' }} />
          <Box>
            <Typography variant="body2" role="status" sx={{ fontWeight: 700, wordBreak: 'keep-all' }}>
              {translate('{{phone}} 번호로 결제 링크를 문자로 보냈습니다.', { phone: 번호가림(링크.문자.번호) })}
            </Typography>
            <Typography variant="caption" sx={{ display: 'block', mt: 0.25, color: 'text.secondary', wordBreak: 'keep-all' }}>
              {translate('문자가 오지 않으면 번호를 확인해 다시 보내거나, 링크를 복사해 보내 주세요.')}
            </Typography>
          </Box>
        </Stack>
      ) : !안됨 && (
        <Typography variant="body2" sx={{ fontWeight: 700, wordBreak: 'keep-all' }}>{translate('결제 링크를 문자로도 보낼 수 있습니다.')}</Typography>
      )}
      {안됨 && (
        <Typography variant="body2" role="alert" sx={{ mt: 보냄 ? 1 : 0, color: 'error.main', wordBreak: 'keep-all' }}>{translate(문자결과글[안됨] ?? 문자결과글.failed)}</Typography>
      )}
      <Stack direction="row" spacing={1} sx={{ mt: 2 }}>
        <TextField fullWidth size="small" type="tel" label={translate('링크 받을 휴대폰번호')} value={번호} placeholder="010-1234-5678"
          sx={{ '& .MuiInputBase-root': { bgcolor: 'background.paper' } }}
          onChange={(e) => { set번호(sanitizePhoneInput(e.target.value)); set알림(''); }}
          onKeyDown={(e) => { if (e.key === 'Enter' && !보내는중) 보내기(); }} />
        <Button variant="outlined" color="inherit" disabled={보내는중 || 막음} onClick={보내기} sx={{ flexShrink: 0, whiteSpace: 'nowrap' }}>
          {translate(결과 ? '문자 다시 보내기' : '문자 보내기')}
        </Button>
      </Stack>
    </Box>
  );
};

const PayLinkView = () => {
  const router = useRouter();
  const { translate, currentLang } = useLocales();
  const { themeDnsData } = useSettingsContext();
  const { user } = useAuthContext();
  const mainColor = themeDnsData?.theme_css?.main_color || '#111111';
  const ord = String(router.query?.ord_num || '');

  const [링크, set링크] = useState(undefined);      // undefined = 아직 안 읽음, null = 이 탭에 없음
  const [상태, set상태] = useState({ state: 'waiting', retry: false });
  const [남음, set남음] = useState(null);
  const [처리중, set처리중] = useState('');          // reissue · close
  const [안내, set안내] = useState('');              // 새 링크·그만두기가 거절된 이유

  useEffect(() => {
    if (!router.isReady) return;
    set링크(링크읽기(ord));
  }, [router.isReady, ord]);

  const 결제완료로 = useCallback(() => {
    링크지우기();
    router.replace(`/shop/auth/pay-result?result_cd=0000&ord_num=${encodeURIComponent(ord)}`);
  }, [ord]);

  // 서버에 묻기. 새 링크를 받는 사이에 온 늦은 답이 화면을 되돌리지 않게, 보낸 때의 링크와 같을 때만 쓴다.
  const 지금주소 = useRef('');
  지금주소.current = 링크?.url ?? '';
  const 묻는중 = useRef(false);
  const 묻기 = useCallback(async () => {
    if (!링크?.token || 묻는중.current) return;
    묻는중.current = true;
    const 보낸주소 = 링크.url;
    const r = await 링크요청('status', 링크);
    묻는중.current = false;
    if (!r.ok || 지금주소.current !== 보낸주소) return;
    const s = r.data ?? {};
    if (s.state === 'paid') { 결제완료로(); return; }
    if (!s.state || s.state === 'unknown') return;
    // 다른 탭에서 새 링크를 받았거나, 새 링크를 만든 응답이 끊겨 못 받았다 — 이 화면의 링크는 이미 닫혔다
    if (s.issue && 링크.번째 && Number(s.issue) !== Number(링크.번째) && s.state !== 'checking') { set상태({ state: 'closed', retry: false }); return; }
    set상태({ state: s.state, retry: !!s.retry });
  }, [링크, 결제완료로]);

  const 만료 = 남음 === 0;
  const 기다림 = ['waiting', 'opened'].includes(상태.state);
  const 끝난링크 = 상태.retry || 만료 || ['failed', 'expired', 'closed'].includes(상태.state);
  const 계속물음 = !!링크 && !['closed', 'none'].includes(상태.state);
  useEffect(() => {
    if (!계속물음 || 처리중) return undefined;
    const 묻자 = () => { if (document.visibilityState === 'visible') 묻기(); };
    묻자();
    const t = setInterval(묻자, 끝난링크 && !상태.retry ? 느린간격 : 묻는간격);
    document.addEventListener('visibilitychange', 묻자);   // 결제하고 이 화면으로 돌아오면 바로 묻는다
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', 묻자); };
  }, [계속물음, 처리중, 끝난링크, 상태.retry, 묻기]);

  useEffect(() => {
    if (!링크?.끝) return undefined;
    const 셈 = () => set남음(Math.max(0, Math.round((링크.끝 - Date.now()) / 1000)));
    셈();
    const t = setInterval(셈, 1000);
    return () => clearInterval(t);
  }, [링크]);

  const 복사 = async () => {
    try {
      await navigator.clipboard.writeText(링크.url);
      toast.success(translate('링크를 복사했습니다.'));
    } catch (e) {
      toast.error(translate('복사하지 못했습니다. 링크를 길게 눌러 직접 복사해 주세요.'));
    }
  };

  const 새링크받기 = async () => {
    set처리중('reissue'); set안내('');
    // 앞 링크를 문자로 보냈으면 새 링크도 같은 번호로 보낸다
    const r = await 링크요청('reissue', 링크, 링크.문자?.번호 ? { link_phone: 링크.문자.번호 } : {});
    set처리중('');
    if (r.ok && r.data?.state === 'paid') { 결제완료로(); return; }
    if (!r.ok || !r.data?.url) { set안내(r.message || '새 링크를 만들지 못했습니다. 잠시 후 다시 시도해 주세요.'); return; }
    const 새것 = { ...링크, url: r.data.url, 번째: r.data.issue, 끝: Date.now() + (Number(r.data.remain_sec) || 0) * 1000,
      sig: r.data.link_sig, 문자: r.data.link_sig ? { 번호: 링크.문자?.번호 || '', 결과: r.data.link_sms || '' } : null };
    링크저장(새것);
    set남음(null);
    set상태({ state: 'waiting', retry: false });
    set링크(새것);
    toast.success(translate('새 링크를 받았습니다. 앞의 링크로는 결제할 수 없습니다.'));
  };

  const 문자바꾸기 = (문자) => { const 새것 = { ...링크, 문자 }; 링크저장(새것); set링크(새것); };

  // 링크를 닫고 주문서로 돌아간다. 이 탭에 주문서 입력값이 없으면 장바구니로(결제 결과 화면과 같은 규칙).
  const 다른방법으로 = async () => {
    set처리중('close'); set안내('');
    const r = await 링크요청('close', 링크);
    if (r.ok && r.data?.state === 'paid') { 결제완료로(); return; }
    if (!r.ok) { set처리중(''); set안내(r.message || '링크 상태를 확인하지 못했습니다. 잠시 후 다시 시도해 주세요.'); return; }
    링크지우기();
    const 초안 = peekRetryDraft(ord);
    router.replace(초안 ? `/shop/auth/order?${초안.buynow ? 'buynow=1&' : ''}retry=${encodeURIComponent(ord)}` : '/shop/auth/cart');
  };

  if (링크 === undefined) return <Wrappers />;

  // 다른 기기·새 탭에서 열었거나 오래된 주소 — 링크는 다시 보여 줄 수 없다
  if (링크 === null || 상태.state === 'none') {
    return (
      <Wrappers>
        <Stack alignItems="center" sx={{ pt: 4, pb: 3 }}>
          <Icon icon="mdi:link-off" style={{ fontSize: '4rem', color: '#9e9e9e' }} />
          <Typography variant="h6" sx={{ fontWeight: 800, mt: 1.5, textAlign: 'center' }}>{translate('결제 링크를 보여 드릴 수 없습니다.')}</Typography>
          <Typography variant="body2" sx={{ color: 'text.secondary', mt: 0.75, textAlign: 'center', wordBreak: 'keep-all' }}>
            {translate('결제 링크는 주문한 화면에서만 볼 수 있습니다. 결제가 끝났는지는 주문내역에서 확인해 주세요.')}
          </Typography>
        </Stack>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
          <Button fullWidth variant="outlined" color="inherit" onClick={() => router.push('/shop')}>{translate('쇼핑 계속하기')}</Button>
          <Button fullWidth variant="contained" onClick={() => router.push(user?.id ? '/shop/auth/history' : 비회원조회주소(ord))}>
            {user?.id ? translate('주문내역 보기') : translate('주문 조회하기')}
          </Button>
        </Stack>
      </Wrappers>
    );
  }

  const 확인중 = 상태.state === 'checking';
  const 보기 = 확인중
    ? { icon: 'mdi:progress-clock', color: '#f0a020', 제목: '결제를 확인하고 있습니다.', 글: '잠시만 기다려 주세요. 창을 닫거나 다시 결제하지 마세요.' }
    : 상태.retry
      ? { icon: 'mdi:alert-circle-outline', color: '#f0a020', 제목: '결제가 한 번 실패했습니다.', 글: '결제하던 화면에서 다시 결제하거나, 새 링크를 받아 결제해 주세요. 처음 링크로는 결제할 수 없습니다.' }
      : 상태.state === 'failed'
        ? { icon: 'mdi:close-circle-outline', color: '#d33', 제목: '결제에 실패하였습니다.', 글: '새 링크를 받거나 다른 방법으로 결제해 주세요.' }
        : 상태.state === 'closed'
          ? { icon: 'mdi:link-off', color: '#9e9e9e', 제목: '결제 링크가 닫혔습니다.', 글: '새 링크를 받거나 다른 방법으로 결제해 주세요.' }
        : 끝난링크
          ? { icon: 'mdi:clock-alert-outline', color: '#9e9e9e', 제목: '결제 링크의 유효시간이 지났습니다.', 글: '새 링크를 받거나 다른 방법으로 결제해 주세요.' }
          : { icon: 'mdi:link-variant', color: mainColor, 제목: '아직 결제 전입니다.', ...(링크.문자?.결과 === 'sent'
            ? { 글: '문자로 보낸 링크를 열면 결제할 수 있습니다. QR이나 아래 링크로 결제해도 됩니다.' }
            : { 글: 'QR을 휴대폰으로 찍거나 링크를 열어 결제해 주세요. 결제할 분에게 링크를 보내도 됩니다.' }) };
  const 링크보임 = 기다림 && !끝난링크;

  return (
    <Wrappers>
      <Stack alignItems="center" sx={{ pt: 2, pb: 2.5 }}>
        <Icon icon={보기.icon} style={{ fontSize: '3.5rem', color: 보기.color }} />
        <Typography variant="h6" sx={{ fontWeight: 800, mt: 1, textAlign: 'center', wordBreak: 'keep-all' }}>{translate(보기.제목)}</Typography>
        <Typography variant="body2" sx={{ color: 'text.secondary', mt: 0.75, textAlign: 'center', wordBreak: 'keep-all' }}>{translate(보기.글)}</Typography>
      </Stack>

      <Card sx={{ mb: 2 }}>
        <CardContent>
          <Stack direction="row" justifyContent="space-between" alignItems="flex-start" spacing={2}>
            <Typography variant="body2" sx={{ wordBreak: 'break-word' }}>{링크.item_name}</Typography>
            {Number(링크.amount) > 0 && (
              <Typography variant="subtitle1" sx={{ fontWeight: 800, whiteSpace: 'nowrap' }}>{commarNumberWithUnit(링크.amount, currentLang?.value)}</Typography>
            )}
          </Stack>
          <Typography variant="caption" sx={{ color: 'text.secondary', wordBreak: 'break-all' }}>{translate('주문번호')} {ord}</Typography>

          {링크보임 && 링크.문자 && <LinkSms key={링크.url} 링크={링크} 바꾸기={문자바꾸기} 막음={!!처리중} />}
          {링크보임 && (
            <Stack alignItems="center" spacing={2} sx={{ mt: 2.5 }}>
              <Box sx={{ p: 1.5, bgcolor: '#fff', border: '1px solid', borderColor: 'divider', borderRadius: 1, lineHeight: 0 }}>
                <QRCodeCanvas value={링크.url} size={184} level="M" />
              </Box>
              {남음 !== null && (
                <Typography variant="body2" role="timer">
                  {translate('남은 시간')} <b style={{ fontVariantNumeric: 'tabular-nums' }}>{분초(남음)}</b>
                </Typography>
              )}
              {상태.state === 'opened' && (
                <Typography variant="body2" sx={{ color: 'primary.main', fontWeight: 600, textAlign: 'center' }}>{translate('링크를 열었습니다. 결제를 기다리고 있습니다.')}</Typography>
              )}
              <TextField fullWidth size="small" value={링크.url} inputProps={{ readOnly: true, 'aria-label': translate('결제 링크') }}
                onFocus={(e) => e.target.select()} />
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ width: '100%' }}>
                <Button fullWidth size="large" variant="outlined" color="inherit" onClick={복사}
                  startIcon={<Icon icon="mdi:content-copy" />}>{translate('링크 복사')}</Button>
                {/* 새 탭으로 연다 — 이 화면은 남아서 결제가 끝난 것을 확인한다 */}
                <Button fullWidth size="large" variant="contained" component="a" href={링크.url} target="_blank" rel="noopener noreferrer"
                  startIcon={<Icon icon="mdi:open-in-new" />}>{translate('이 기기에서 결제하기')}</Button>
              </Stack>
            </Stack>
          )}
          {끝난링크 && !확인중 && (
            <Button fullWidth size="large" variant="contained" sx={{ mt: 2.5 }} disabled={!!처리중} onClick={새링크받기}>{translate('새 링크 받기')}</Button>
          )}
        </CardContent>
      </Card>

      {안내 && (
        <Typography variant="body2" role="alert" sx={{ color: 'error.main', textAlign: 'center', mb: 1.5, wordBreak: 'keep-all' }}>{translate(안내)}</Typography>
      )}
      {!확인중 && (
        <Button fullWidth variant="text" color="inherit" disabled={!!처리중} onClick={다른방법으로}>{translate('다른 방법으로 결제하기')}</Button>
      )}
      {링크보임 && (
        <Typography variant="caption" sx={{ display: 'block', mt: 2, color: 'text.secondary', textAlign: 'center', wordBreak: 'keep-all' }}>
          {translate('결제가 끝나면 이 화면이 저절로 바뀝니다. 화면을 닫아도 결제하면 주문이 완료됩니다.')}
        </Typography>
      )}
    </Wrappers>
  );
};

export default PayLinkView;
