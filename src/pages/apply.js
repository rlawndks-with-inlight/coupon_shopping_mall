import { useRouter } from 'next/router';
import { useEffect, useState } from 'react';
import {
  Box,
  Container,
  Stack,
  Typography,
  TextField,
  Button,
  Grid,
  InputAdornment,
  MenuItem,
  Select,
  Divider,
  Alert,
} from '@mui/material';
import toast from 'react-hot-toast';
import axios from 'axios';
import MainSiteLayout, { MAIN_DOMAIN } from 'src/components/main-site/MainSiteLayout';
import AgreementBox from 'src/components/main-site/AgreementBox';
import { FRAMES } from 'src/components/main-site/frameList';
import { useSubpageT, useFrameT } from 'src/components/main-site/landingStrings';

// 칸마다 maxLength 는 신청서 DB 칸(merchant_applications)에 맞췄다(2026-11-23). 승인하면 브랜드 칸으로 옮겨 담는데,
// 브랜드 칸도 같은 크기로 늘렸다(상호·통신판매업신고번호 120, 대표자 60). 담당자 이름은 관리자 계정 이름(암호화 칸)으로
// 들어가 50자까지만 받는다.
const initial = {
  business_name: '',
  business_number: '',
  mail_order_number: '',
  business_type: '',
  ceo_name: '',
  ceo_phone: '',
  ceo_email: '',
  manager_name: '',
  manager_phone: '',
  manager_email: '',
  cs_phone: '',
  referrer_name: '',
  desired_slug: '',
  selected_frame: '',
};

const isValidEmail = (v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
const isValidPhone = (v) => /^[0-9-+\s()]{8,20}$/.test(v);
const isValidBizNo = (v) => /^[0-9]{10}$/.test(v.replace(/[\s-]/g, ''));
const isValidSlug = (v) => /^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$/.test(v);

const Section = ({ title, children }) => (
  <Box sx={{ mb: 4 }}>
    <Typography sx={{ fontSize: 11, letterSpacing: 3, color: '#888', fontWeight: 700, mb: 1 }}>
      {title}
    </Typography>
    <Divider sx={{ borderColor: '#111', borderBottomWidth: 2, mb: 2.5 }} />
    {children}
  </Box>
);

const Field = ({ label, required, children }) => (
  <Box>
    <Typography sx={{ fontSize: 12, fontWeight: 700, mb: 0.75, color: '#333' }}>
      {label}
      {required && <Box component="span" sx={{ color: '#d33', ml: 0.5 }}>*</Box>}
    </Typography>
    {children}
  </Box>
);

// 이메일 입력 — [아이디] @ [도메인] + 도메인 선택(직접입력/주요 도메인).
//
// ⚠ 부모에는 늘 **완성된 이메일 문자열 하나**(local@domain)만 넘긴다.
//   폼 상태(ceo_email·manager_email)·백엔드 검증·저장·메일 발송은 예전과 100% 동일하다
//   — 바뀌는 것은 입력 위젯의 겉모습뿐이다(값 형식이 그대로여야 저장/전송이 안 깨진다).
const EMAIL_DOMAINS = ['gmail.com', 'naver.com', 'daum.net', 'hanmail.net', 'nate.com', 'kakao.com'];

const EmailField = ({ value = '', onChange, error, helperText }) => {
  const at = String(value).indexOf('@');
  const local = at >= 0 ? value.slice(0, at) : value;
  const domain = at >= 0 ? value.slice(at + 1) : '';
  const preset = EMAIL_DOMAINS.includes(domain);
  // 프리셋 도메인이면 도메인칸을 잠그고, 그 외(빈값·직접입력)엔 직접 입력하게 연다.
  const [manual, setManual] = useState(!preset);
  const useManual = manual || !preset;

  const emit = (l, d) => {
    const L = String(l ?? '').trim();
    const D = String(d ?? '').trim();
    onChange(L || D ? `${L}@${D}` : '');
  };
  const onSelect = (v) => {
    if (v === '__manual__') { setManual(true); emit(local, domain); }
    else { setManual(false); emit(local, v); }
  };

  return (
    <Box>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
        <TextField
          size="small" placeholder="아이디"
          value={local}
          onChange={(e) => emit(e.target.value, domain)}
          error={!!error}
          sx={{ flex: '1 1 90px', minWidth: 90 }}
        />
        <Typography sx={{ color: '#888' }}>@</Typography>
        <TextField
          size="small" placeholder="도메인"
          value={domain}
          onChange={(e) => emit(local, e.target.value)}
          disabled={!useManual}
          error={!!error}
          sx={{ flex: '1 1 110px', minWidth: 110 }}
        />
        <Select
          size="small"
          value={useManual ? '__manual__' : domain}
          onChange={(e) => onSelect(e.target.value)}
          sx={{ flex: '0 0 auto', minWidth: 100 }}
        >
          <MenuItem value="__manual__">직접입력</MenuItem>
          {EMAIL_DOMAINS.map((d) => <MenuItem key={d} value={d}>{d}</MenuItem>)}
        </Select>
      </Box>
      {helperText ? (
        <Typography sx={{ fontSize: 12, color: error ? '#d33' : '#888', mt: 0.5, ml: 0.5 }}>
          {helperText}
        </Typography>
      ) : null}
    </Box>
  );
};

const ApplyPage = () => {
  const router = useRouter();
  const st = useSubpageT();
  const ft = useFrameT();
  const [form, setForm] = useState(initial);
  const [agreed, setAgreed] = useState(false);
  // 희망 주소 중복 — 제출 뒤에야 알던 것을 입력하는 즉시 알려 준다(가맹점 요청서 2026-09-11 ⑤-2).
  // 검사 자체는 서버(/merchant-application/check-slug)에 이미 있었다: 운영 중인 몰 + 대기 중 신청.
  // idle | checking | ok | taken. 형식이 틀리면 idle(형식 오류는 vSlug 가 말한다).
  const [slugCheck, setSlugCheck] = useState('idle');
  useEffect(() => {
    const slug = String(form.desired_slug || '').toLowerCase().trim();
    if (!isValidSlug(slug)) { setSlugCheck('idle'); return undefined; }
    let alive = true;
    setSlugCheck('checking');
    const timer = setTimeout(async () => {
      try {
        const { data } = await axios.get('/api/merchant-application/check-slug', { params: { name: slug } });
        if (!alive) return;
        setSlugCheck(data?.data?.available === false ? 'taken' : (data?.data?.available === true ? 'ok' : 'idle'));
      } catch (e) { if (alive) setSlugCheck('idle'); }
    }, 500);
    return () => { alive = false; clearTimeout(timer); };
  }, [form.desired_slug]);
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState({});

  const set = (k, v) => {
    setForm((prev) => ({ ...prev, [k]: v }));
    // 고치는 중인 칸의 빨간 안내는 지운다.
    // 제출을 한 번 누르면 그 뒤로는 값을 바로잡아도 다음 제출 때까지 옛 안내가 남아 있었고,
    // 희망 주소 칸에서는 그 안내가 「사용할 수 있는 주소입니다」 까지 가렸다(2026-09-15).
    setErrors((prev) => (prev[k] ? { ...prev, [k]: '' } : prev));
  };

  useEffect(() => {
    if (!router.isReady) return;
    const frameFromQuery = router.query.frame;
    if (frameFromQuery && FRAMES.some((f) => f.key === frameFromQuery)) {
      setForm((prev) => ({ ...prev, selected_frame: String(frameFromQuery) }));
    }
  }, [router.isReady, router.query.frame]);

  const validate = () => {
    const e = {};
    if (!form.business_name.trim()) e.business_name = st('apply.vBizName');
    if (!isValidBizNo(form.business_number)) e.business_number = st('apply.vBizNo');
    if (!form.ceo_name.trim()) e.ceo_name = st('apply.vCeoName');
    if (!isValidPhone(form.ceo_phone)) e.ceo_phone = st('apply.vCeoPhone');
    if (!form.ceo_email.trim() || !isValidEmail(form.ceo_email)) e.ceo_email = st('apply.vEmail');
    if (!form.manager_name.trim()) e.manager_name = st('apply.vMgrName');
    if (!isValidPhone(form.manager_phone)) e.manager_phone = st('apply.vMgrPhone');
    if (!form.manager_email.trim() || !isValidEmail(form.manager_email)) e.manager_email = st('apply.vEmail');
    if (!form.referrer_name.trim()) e.referrer_name = st('apply.vReferrer');
    if (!isValidSlug(form.desired_slug)) {
      e.desired_slug = st('apply.vSlug');
    }
    if (!form.selected_frame) e.selected_frame = st('apply.vFrame');
    if (!agreed) e.agreed = st('apply.vAgreed');
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const onSubmit = async () => {
    if (slugCheck === 'taken') {
      setErrors((prev) => ({ ...prev, desired_slug: st('apply.tDupSlug') }));
      toast.error(st('apply.tDupSlug'));
      return;
    }
    if (!validate()) {
      toast.error(st('apply.tCheckInput'));
      return;
    }
    setSubmitting(true);
    try {
      const trimmed = Object.fromEntries(
        Object.entries(form).map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v])
      );
      const payload = {
        ...trimmed,
        business_number: trimmed.business_number.replace(/[\s-]/g, ''),
        agreement_agreed: true,
      };
      const { data } = await axios.post('/api/merchant-application', payload);
      if (data?.result === 100) {
        toast.success(st('apply.tSuccess'));
        router.push('/apply-complete');
      } else if (data?.result === -101) {
        setErrors((prev) => ({ ...prev, desired_slug: st('apply.tDupSlug') }));
        toast.error(st('apply.tDupSlug'));
      } else if (data?.result === -105) {
        setErrors((prev) => ({ ...prev, referrer_name: st('apply.vReferrer') }));
        toast.error(st('apply.vReferrer'));
      } else {
        toast.error(data?.message || st('apply.tError'));
      }
    } catch (err) {
      // 백엔드 response 헬퍼는 음수 코드(-101 중복 등)도 HTTP 500으로 보내므로,
      // 에러 응답 본문(err.response.data)을 읽어 구체 메시지를 표시한다.
      const resp = err?.response?.data;
      if (resp?.result === -101) {
        setErrors((prev) => ({ ...prev, desired_slug: st('apply.tDupSlug') }));
        toast.error(st('apply.tDupSlug'));
      } else if (resp?.result === -105) {
        setErrors((prev) => ({ ...prev, referrer_name: st('apply.vReferrer') }));
        toast.error(st('apply.vReferrer'));
      } else if (resp?.result === -200 || resp?.result == null) {
        toast.error(st('apply.tServerError'));
      } else if (resp?.message) {
        toast.error(resp.message);
      } else {
        toast.error(st('apply.tServerError'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Container maxWidth="md" sx={{ py: { xs: 5, md: 8 } }}>
      <Stack spacing={1} mb={4}>
        <Typography sx={{ fontSize: 12, letterSpacing: 4, color: '#888', fontWeight: 700 }}>
          APPLICATION
        </Typography>
        <Typography sx={{ fontSize: { xs: 24, md: 32 }, fontWeight: 900, letterSpacing: '-1px' }}>
          {st('apply.title')}
        </Typography>
        <Typography sx={{ fontSize: 13, color: '#666', mt: 0.5 }}>
          {st('apply.desc')}
        </Typography>
      </Stack>

      <Section title={st('apply.sec1')}>
        <Grid container spacing={2}>
          <Grid item xs={12} sm={6}>
            <Field label={st('apply.fBizName')} required>
              <TextField
                fullWidth
                size="small"
                value={form.business_name}
                inputProps={{ maxLength: 120 }}
                onChange={(e) => set('business_name', e.target.value)}
                error={!!errors.business_name}
                helperText={errors.business_name || ''}
              />
            </Field>
          </Grid>
          <Grid item xs={12} sm={6}>
            <Field label={st('apply.fBizNo')} required>
              <TextField
                fullWidth
                size="small"
                placeholder={st('apply.phBizNo')}
                value={form.business_number}
                inputProps={{ maxLength: 20 }}
                onChange={(e) => set('business_number', e.target.value)}
                error={!!errors.business_number}
                helperText={errors.business_number || ''}
              />
            </Field>
          </Grid>
          <Grid item xs={12} sm={6}>
            <Field label={st('apply.fMailOrder')}>
              <TextField
                fullWidth
                size="small"
                placeholder={st('apply.phMailOrder')}
                value={form.mail_order_number}
                inputProps={{ maxLength: 120 }}
                onChange={(e) => set('mail_order_number', e.target.value)}
              />
            </Field>
          </Grid>
          <Grid item xs={12} sm={6}>
            <Field label={st('apply.fBizType')}>
              <TextField
                fullWidth
                size="small"
                placeholder={st('apply.phBizType')}
                value={form.business_type}
                inputProps={{ maxLength: 60 }}
                onChange={(e) => set('business_type', e.target.value)}
              />
            </Field>
          </Grid>
        </Grid>
      </Section>

      <Section title={st('apply.sec2')}>
        <Grid container spacing={2}>
          <Grid item xs={12} sm={6} md={3}>
            <Field label={st('apply.fCeoName')} required>
              <TextField
                fullWidth
                size="small"
                value={form.ceo_name}
                inputProps={{ maxLength: 60 }}
                onChange={(e) => set('ceo_name', e.target.value)}
                error={!!errors.ceo_name}
                helperText={errors.ceo_name || ''}
              />
            </Field>
          </Grid>
          <Grid item xs={12} sm={6} md={3}>
            <Field label={st('apply.fCeoPhone')} required>
              <TextField
                fullWidth
                size="small"
                placeholder="010-0000-0000"
                value={form.ceo_phone}
                inputProps={{ maxLength: 30 }}
                onChange={(e) => set('ceo_phone', e.target.value)}
                error={!!errors.ceo_phone}
                helperText={errors.ceo_phone || ''}
              />
            </Field>
          </Grid>
          <Grid item xs={12} md={6}>
            <Field label={st('apply.fCeoEmail')} required>
              <EmailField
                value={form.ceo_email}
                onChange={(v) => set('ceo_email', v)}
                error={!!errors.ceo_email}
                helperText={errors.ceo_email || ''}
              />
            </Field>
          </Grid>
        </Grid>
      </Section>

      <Section title={st('apply.sec3')}>
        <Grid container spacing={2}>
          <Grid item xs={12} sm={6} md={3}>
            <Field label={st('apply.fMgrName')} required>
              <TextField
                fullWidth
                size="small"
                value={form.manager_name}
                inputProps={{ maxLength: 50 }}
                onChange={(e) => set('manager_name', e.target.value)}
                error={!!errors.manager_name}
                helperText={errors.manager_name || ''}
              />
            </Field>
          </Grid>
          <Grid item xs={12} sm={6} md={3}>
            <Field label={st('apply.fMgrPhone')} required>
              <TextField
                fullWidth
                size="small"
                placeholder="010-0000-0000"
                value={form.manager_phone}
                inputProps={{ maxLength: 30 }}
                onChange={(e) => set('manager_phone', e.target.value)}
                error={!!errors.manager_phone}
                helperText={errors.manager_phone || ''}
              />
            </Field>
          </Grid>
          <Grid item xs={12} md={6}>
            <Field label={st('apply.fMgrEmail')} required>
              <EmailField
                value={form.manager_email}
                onChange={(v) => set('manager_email', v)}
                error={!!errors.manager_email}
                helperText={errors.manager_email || ''}
              />
            </Field>
          </Grid>
        </Grid>
      </Section>

      <Section title={st('apply.sec4')}>
        <Grid container spacing={2}>
          <Grid item xs={12} sm={6}>
            <Field label={st('apply.fCsPhone')}>
              <TextField
                fullWidth
                size="small"
                placeholder={st('apply.phCsPhone')}
                value={form.cs_phone}
                inputProps={{ maxLength: 30 }}
                onChange={(e) => set('cs_phone', e.target.value)}
              />
            </Field>
          </Grid>
          <Grid item xs={12} sm={6}>
            {/* 영업추천인 필수 — 추천인 없으면 신청 불가(가맹점 요청서 2026-09-11 → 사장님 결정). 서버도 -105 로 거부한다. */}
            <Field label={st('apply.fReferrer')} required>
              <TextField
                fullWidth
                size="small"
                placeholder={st('apply.phReferrer')}
                value={form.referrer_name}
                inputProps={{ maxLength: 60 }}
                onChange={(e) => set('referrer_name', e.target.value)}
                error={!!errors.referrer_name}
                helperText={errors.referrer_name || ''}
              />
            </Field>
          </Grid>
        </Grid>
      </Section>

      <Section title={st('apply.sec5')}>
        <Field label={st('apply.fSlug')} required>
          <TextField
            fullWidth
            size="small"
            placeholder={st('apply.phSlug')}
            value={form.desired_slug}
            inputProps={{ maxLength: 40 }}
            onChange={(e) => set('desired_slug', e.target.value.toLowerCase().trim())}
            error={!!errors.desired_slug || slugCheck === 'taken'}
            helperText={errors.desired_slug
              || (slugCheck === 'taken' ? st('apply.tDupSlug')
                : slugCheck === 'ok' ? `${st('apply.slugOk')} — ${form.desired_slug}.${MAIN_DOMAIN}`
                  : slugCheck === 'checking' ? st('apply.slugChecking')
                    : `${st('apply.exampleLabel')}: ${form.desired_slug || st('apply.slugExampleWord')}.${MAIN_DOMAIN}`)}
            InputProps={{
              endAdornment: <InputAdornment position="end">.{MAIN_DOMAIN}</InputAdornment>,
            }}
          />
        </Field>
      </Section>

      <Section title={st('apply.sec6')}>
        <Field label={st('apply.fFrame')} required>
          <TextField
            select
            fullWidth
            size="small"
            value={form.selected_frame}
            onChange={(e) => set('selected_frame', e.target.value)}
            error={!!errors.selected_frame}
            helperText={errors.selected_frame || ''}
          >
            <MenuItem value="">
              <em>{st('apply.framePlaceholder')}</em>
            </MenuItem>
            {FRAMES.map((f) => {
              const fi = ft(f.key);
              return (
              <MenuItem key={f.key} value={f.key}>
                {`${f.no.toString().padStart(2, '0')} — ${fi.title} (${fi.keyword})`}
              </MenuItem>
              );
            })}
          </TextField>
          <Typography sx={{ fontSize: 12, color: '#777', mt: 0.75 }}>
            {st('apply.frameHintPre')}
            <Box
              component="span"
              onClick={() => window.open('/frames', '_blank')}
              sx={{ color: '#111', fontWeight: 700, cursor: 'pointer', textDecoration: 'underline' }}
            >
              {st('apply.frameHintLink')}
            </Box>
            {st('apply.frameHintPost')}
          </Typography>
        </Field>
      </Section>

      <Section title={st('apply.sec7')}>
        {/* agreed / agreeLabel 은 넘기지 않는다 — AgreementBox 가 받지 않는 이름이었다.
            약관 동의가 '한 줄 체크' 에서 '항목별 개별 동의'(개인정보보호법상 원칙)로 바뀌면서
            라벨은 사전(agreeAllLabel)이, 체크 상태는 AgreementBox 안이 들고 있다.
            여기서는 '전부 동의했는가' 만 onChange 로 돌려받는다. */}
        <AgreementBox
          onChange={setAgreed}
          error={!!errors.agreed}
          errorText={st('apply.agreeError')}
        />
      </Section>

      {Object.keys(errors).length > 0 && (
        <Alert severity="warning" sx={{ mb: 3 }}>
          {st('apply.alertWarn')}
        </Alert>
      )}

      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} justifyContent="flex-end">
        <Button
          variant="outlined"
          onClick={() => router.push('/')}
          sx={{ borderColor: '#999', color: '#555', borderRadius: 999, px: 4, py: 1.25 }}
        >
          {st('apply.cancel')}
        </Button>
        <Button
          variant="contained"
          onClick={onSubmit}
          disabled={submitting}
          sx={{
            bgcolor: '#111',
            color: '#fff',
            fontWeight: 700,
            borderRadius: 999,
            px: 5,
            py: 1.25,
            '&:hover': { bgcolor: '#000' },
            '&.Mui-disabled': { bgcolor: '#999', color: '#fff' },
          }}
        >
          {submitting ? st('apply.submitting') : st('apply.submit')}
        </Button>
      </Stack>
    </Container>
  );
};

ApplyPage.getLayout = (page) => <MainSiteLayout>{page}</MainSiteLayout>;

export default ApplyPage;
