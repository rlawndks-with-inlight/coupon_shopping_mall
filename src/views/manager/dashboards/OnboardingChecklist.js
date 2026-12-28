import { useEffect, useMemo, useState } from 'react';
import { Card, Box, Stack, Typography, Button, LinearProgress, IconButton } from '@mui/material';
import { Icon } from '@iconify/react';
import { useRouter } from 'next/router';
import axios from 'axios';
import { useSettingsContext } from 'src/components/settings';
import { apiManager } from 'src/utils/api';
import { isShopgoMerchant } from 'src/utils/is-shopgo';
import { HOME_TEXT_SCHEMA } from 'src/data/home-texts';
import { isShopSectionBuilder, isBlogSectionBuilder, mainDesignRoute } from 'src/utils/section-builder';

// 신규 가맹점 온보딩 체크리스트 — 대시보드 상단.
// 완료 여부는 이미 로드된 데이터로 자동 감지(표시용). 필수 완료로 자동으로 접히지는 않는다.
//
// [닫기 → 접기로 바꾼 이유 — 2026-08-31 요청]
// 원래는 X 를 누르면 setting_obj.onboarding_dismissed 가 저장되며 **영영 사라졌다.**
//   · 범위가 매장 전체다 — 직원 한 명이 누르면 사장님 화면에서도 없어진다.
//   · 기기를 가리지 않는다. 다른 PC·폰에서도 안 보인다.
//   · **되살리는 길이 어디에도 없었다.** DB 를 직접 고치는 수밖에 없었다.
// 인터넷을 잘 모르는 가맹점이 "이게 뭐지" 하고 확인을 누르면 그날로 안내가 사라졌다.
// 그래서 「없애기」를 「접기」로 바꿨다 — 한 줄로 접힐 뿐 언제든 다시 편다.
//
// ⚠ 다시 '영구 숨김' 으로 되돌리지 말 것. 없앨 거면 되살리는 길을 먼저 만들어야 한다.
// ⚠ 예전에 닫아 버린 매장(onboarding_dismissed=1)도 **접힌 상태로 되살아난다.**
//   그래서 DB 손볼 것 없이 그 매장들이 안내를 되찾는다.
const OnboardingChecklist = () => {
  const router = useRouter();
  const { themeDnsData, themeCategoryList } = useSettingsContext();
  // null = 이번 화면에서 아직 안 건드림 → 서버에 저장된 값을 따른다.
  // (저장 뒤에도 themeDnsData 는 그대로라, 이 값이 있어야 방금 누른 게 화면에 남는다)
  const [접힘로컬, set접힘로컬] = useState(null);

  const dns = themeDnsData ?? {};
  const so = dns.setting_obj ?? {};
  const isShop = Number(dns.shop_demo_num) > 0;
  const isBlog = Number(dns.blog_demo_num) > 0;
  // 대표 상품 지정은 단일/소수 상품 데모(블로그 4~9, useFeaturedProduct 사용)만 해당.
  // 섹션 빌더형(블로그 1·2·3)은 blog_obj로 상품 배치 → 대표상품 무관.
  const isSingleProductBlog = [4, 5, 6, 7, 8, 9].includes(Number(dns.blog_demo_num));
  // 메인페이지관리(섹션 편집)가 존재하는 데모인지. 고정 레이아웃 데모는 편집 대상이 없으므로
  // '메인페이지 꾸미기'를 띄우면 영영 미완료로 남고 클릭해도 메뉴가 없다. → 홈 문구로 대체.
  // 판정 규칙은 utils/section-builder 하나만 본다(같은 규칙이 세 곳에 복사돼 있다가 어긋난 적이 있다).
  const isSectionBuilder = isShopSectionBuilder(dns) || isBlogSectionBuilder(dns);
  const hasHomeTexts = Object.keys(HOME_TEXT_SCHEMA).map(Number).includes(Number(dns.blog_demo_num));

  // '상품 등록' 완료 여부는 상품 목록 API 로 직접 센다.
  //
  // 예전엔 themeDnsData.products 를 봤는데 그 값은 채워지지 않는다
  // (디자인관리 › 대표 상품의 후보 목록이 늘 비어 있던 것과 같은 원인이다).
  // 그래서 상품을 아무리 등록해도 '상품 등록'이 미완료로 남고 '판매 준비: 아직'이
  // 영영 고정됐다 — 체크리스트가 끝나지 않으니 신규 가맹점은 뭘 더 해야 하는지 알 수 없었다.
  //
  // null = 아직 확인 전(완료로 치지 않는다). 목록은 1건만 받아 개수만 본다.
  const [productCount, setProductCount] = useState(null);
  useEffect(() => {
    let alive = true;
    // 체크리스트가 뜨지 않는 브랜드에서는 굳이 부르지 않는다(아래 early return 과 같은 조건).
    // ⚠ 접혀 있어도 부른다 — 접힌 줄에도 「n/m 완료」를 보여 주기 때문이다.
    if (!dns?.id || !isShopgoMerchant(dns)) return;
    (async () => {
      const result = await apiManager('products', 'list', { page: 1, page_size: 1 });
      if (!alive || !result) return;
      setProductCount(Number(result?.total ?? result?.content?.length ?? 0) || 0);
    })();
    return () => { alive = false; };
  }, [dns?.id]);

  // 새 주문 알림(문자)을 켰는지 — 기본이 꺼짐이라 여기서 알려 주지 않으면 있는 줄 모른다(2026-12-28 사장님).
  // null = 확인 전(완료로 치지 않는다) · true/false = 켬/끔 · '없음' = 볼 수 없는 계정(레벨 40 미만)이거나 못 읽음 → 줄을 빼 둔다.
  const [알림, set알림] = useState(null);
  useEffect(() => {
    let alive = true;
    if (!dns?.id || !isShopgoMerchant(dns)) return;
    axios.get('/api/order-alert')
      .then(({ data: res }) => { if (alive) set알림(Boolean(res?.data?.new_order_on)); })
      .catch(() => { if (alive) set알림('없음'); });
    return () => { alive = false; };
  }, [dns?.id]);

  const catDone = (themeCategoryList ?? []).some((g) => (g?.product_categories?.length ?? 0) > 0);
  // 마이그레이션 브랜드는 합성 그룹 id=0(falsy) 이므로 존재 여부로 판단(?? 0 로 0 도 유효 라우팅).
  const catRoute = (themeCategoryList ?? [])[0]
    ? `/manager/products/categories/${(themeCategoryList ?? [])[0]?.id ?? 0}`
    : '/manager/products/category-groups';

  const steps = useMemo(() => {
    const settingRoute = `/manager/settings/default/${dns?.id}`;
    const list = [
      { key: 'basic', label: '쇼핑몰 기본정보 (상호·로고)', tag: '권장', done: !!dns?.logo_img, route: settingRoute },
      { key: 'company', label: '회사·판매자 정보', tag: '권장', done: !!dns?.company_name, route: settingRoute },
      { key: 'delivery', label: '배송비 설정', tag: '권장', note: '미설정 시 무료배송', done: Number(so?.delivery_fee_default) > 0 || Number(so?.free_ship_min) > 0, route: settingRoute },
      { key: 'category', label: '카테고리 등록', tag: '필수', required: true, done: catDone, route: catRoute },
      { key: 'product', label: '상품 등록', tag: '필수', required: true, done: (productCount ?? 0) > 0, route: '/manager/products/list', note: catDone ? '' : '카테고리를 먼저 등록하세요' },
      ...(isSingleProductBlog ? [{ key: 'featured', label: '대표 상품 지정', tag: '조건부', done: (so?.featured_product_ids?.length ?? 0) > 0, route: '/manager/designs/featured' }] : []),
      { key: 'payment', label: '결제수단 연결', tag: '필수', required: true, hqManaged: true, done: (dns?.payment_modules?.length ?? 0) > 0 },
      ...(isSectionBuilder ? [{ key: 'design', label: '메인페이지 꾸미기', tag: '권장', done: ((dns?.shop_obj?.length ?? 0) + (dns?.blog_obj?.length ?? 0)) > 0, route: mainDesignRoute(dns) }] : []),
      ...(!isSectionBuilder && hasHomeTexts ? [{ key: 'home-texts', label: '홈 화면 문구 작성', tag: '권장', note: '미입력 시 기본 문구', done: Object.keys(so?.home_texts ?? {}).length > 0, route: '/manager/designs/home-texts' }] : []),
      ...(알림 !== '없음' ? [{ key: 'order-alert', label: '새 주문 알림 켜기', tag: '권장', note: '켜 두면 주문이 들어올 때 휴대폰으로 문자가 갑니다', done: 알림 === true, route: '/manager/settings/order-alert' }] : []),
    ];
    return list;
  }, [dns, so, themeCategoryList, catDone, catRoute, isBlog, isShop, isSingleProductBlog, isSectionBuilder, hasHomeTexts, productCount, 알림]);

  const doneCount = steps.filter((s) => s.done).length;
  const requiredAllDone = steps.filter((s) => s.required).every((s) => s.done);

  // 예전에 '닫기'로 없앴던 매장은 접힌 것으로 본다(위 주석 참고).
  const 접힘 = 접힘로컬 ?? (so?.onboarding_collapsed == 1 || so?.onboarding_dismissed == 1);

  // SHOPGO 산하 가맹점만 대상 (본사·타 클라이언트 브랜드 제외)
  if (!isShopgoMerchant(dns)) return null;

  // 접고 펴는 것을 매장에 기억시킨다 — 새로고침할 때마다 다시 펴지면 접은 뜻이 없다.
  // 되돌릴 수 있는 상태라 확인 팝업을 두지 않는다(영구 삭제가 아니라 접는 것이다).
  const 접기토글 = () => {
    const 다음 = !접힘;
    set접힘로컬(다음);
    apiManager('brands', 'update', {
      id: dns?.id,
      // 옛 플래그는 0 으로 지운다 — 안 지우면 다시 펴도 새로고침 때 또 접힌다.
      setting_obj: { ...so, onboarding_collapsed: 다음 ? 1 : 0, onboarding_dismissed: 0 },
    }).catch(() => {});
  };

  const mainColor = dns?.theme_css?.main_color || '#00ab55';

  // 접힌 모습 — 제목과 진행도만 한 줄. 줄 아무 데나 눌러도 펴진다(휴대폰에서 화살표만 노리기 어렵다).
  if (접힘) {
    return (
      <Card
        variant="outlined"
        onClick={접기토글}
        sx={{ px: { xs: 2, md: 2.5 }, py: 1.25, borderRadius: 2, borderColor: '#e0e0e0', cursor: 'pointer' }}
      >
        <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1}>
          <Stack direction="row" alignItems="center" spacing={1} sx={{ minWidth: 0 }}>
            <Typography sx={{ fontSize: 14, fontWeight: 800, whiteSpace: 'nowrap' }}>🚀 쇼핑몰 오픈 준비</Typography>
            <Typography sx={{ fontSize: 13, color: '#888', whiteSpace: 'nowrap' }}>{doneCount}/{steps.length} 완료</Typography>
          </Stack>
          <IconButton size="small" aria-label="펼치기">
            <Icon icon="mdi:chevron-down" fontSize="1.2rem" />
          </IconButton>
        </Stack>
      </Card>
    );
  }

  return (
    <Card variant="outlined" sx={{ p: { xs: 2, md: 2.5 }, borderRadius: 2, borderColor: '#e0e0e0' }}>
      <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 1 }}>
        <Typography sx={{ fontSize: 16, fontWeight: 800 }}>🚀 쇼핑몰 오픈 준비</Typography>
        <Stack direction="row" alignItems="center" spacing={1}>
          <Typography sx={{ fontSize: 13, color: '#888' }}>{doneCount}/{steps.length} 완료</Typography>
          {/* ⚠ X(닫기)가 아니다 — 없애는 게 아니라 접는다. 위 헤더 주석 참고. */}
          <IconButton size="small" onClick={접기토글} aria-label="접기">
            <Icon icon="mdi:chevron-up" fontSize="1.2rem" />
          </IconButton>
        </Stack>
      </Stack>

      <LinearProgress
        variant="determinate"
        value={Math.round((doneCount / steps.length) * 100)}
        sx={{ height: 6, borderRadius: 3, mb: 1.5, bgcolor: '#eee', '& .MuiLinearProgress-bar': { bgcolor: mainColor } }}
      />

      <Stack divider={<Box sx={{ borderTop: '1px solid #f2f2f2' }} />}>
        {steps.map((s) => {
          const statusIcon = s.done
            ? { icon: 'mdi:check-circle', color: mainColor }
            : s.hqManaged
              ? { icon: 'mdi:progress-clock', color: '#f0a020' }
              : { icon: 'mdi:checkbox-blank-circle-outline', color: '#ccc' };
          return (
            <Stack key={s.key} direction="row" alignItems="center" justifyContent="space-between" sx={{ py: 1 }}>
              <Stack direction="row" alignItems="center" spacing={1} sx={{ minWidth: 0 }}>
                <Icon icon={statusIcon.icon} color={statusIcon.color} width={20} height={20} />
                <Box sx={{ minWidth: 0 }}>
                  {/* 완료 항목은 취소선 대신 색만 옅게 — 취소선은 '더는 못 고친다'는 인상을 준다. */}
                  <Typography sx={{ fontSize: 14, fontWeight: s.done ? 400 : 600, color: s.done ? '#9a9aa2' : '#222' }}>
                    <Box component="span" sx={{ fontSize: 11, fontWeight: 700, color: s.tag === '필수' ? '#d33' : '#aaa', mr: 0.75 }}>[{s.tag}]</Box>
                    {s.label}
                  </Typography>
                  {!s.done && s.note && (
                    <Typography sx={{ fontSize: 11, color: '#f0a020' }}>{s.note}</Typography>
                  )}
                </Box>
              </Stack>
              {/* 완료 항목도 '완료' 표시는 유지하되 수정 버튼을 함께 둔다.
                  기존엔 완료되면 버튼이 사라져 배송비·회사정보 등을 다시 고치러 갈 길이 막혔다.
                  본사가 처리하는 항목(결제수단)은 가맹점이 손댈 수 없으므로 버튼 없이 상태만 표시. */}
              {s.hqManaged && !s.done ? (
                <Typography sx={{ fontSize: 12, color: '#f0a020', whiteSpace: 'nowrap', pl: 1 }}>본사 연결 대기중</Typography>
              ) : (
                <Stack direction="row" alignItems="center" spacing={1} sx={{ pl: 1 }}>
                  {s.done && (
                    <Typography sx={{ fontSize: 12, color: mainColor, whiteSpace: 'nowrap' }}>완료</Typography>
                  )}
                  {s.route && (
                    <Button size="small" variant="outlined" onClick={() => router.push(s.route)} sx={{ whiteSpace: 'nowrap' }}>
                      {s.done ? '수정' : '바로가기'}
                    </Button>
                  )}
                </Stack>
              )}
            </Stack>
          );
        })}
      </Stack>

      <Box sx={{ mt: 1.5, pt: 1.5, borderTop: '1px dashed #e5e5e5' }}>
        <Stack direction={{ xs: 'column', sm: 'row' }} alignItems={{ sm: 'center' }} justifyContent="space-between" spacing={1}>
          <Typography sx={{ fontSize: 13 }}>
            <Box component="span" sx={{ fontWeight: 700 }}>판매 준비: </Box>
            {requiredAllDone ? (
              <>
                <Box component="span" sx={{ color: mainColor, fontWeight: 700 }}>완료</Box>
                <Box component="span" sx={{ color: '#888' }}>. 판매를 시작할 수 있습니다. 이 안내는 우측 상단에서 접어 둘 수 있습니다.</Box>
              </>
            ) : (
              <>
                <Box component="span" sx={{ color: '#d33', fontWeight: 700 }}>아직</Box>
                <Box component="span" sx={{ color: '#888' }}>. 카테고리·상품·결제수단이 모두 완료되면 판매가 시작됩니다.</Box>
              </>
            )}
          </Typography>
          <Button size="small" onClick={() => router.push('/manager/guide')} sx={{ whiteSpace: 'nowrap' }} startIcon={<Icon icon="mdi:book-open-variant" />}>
            이용가이드
          </Button>
        </Stack>
      </Box>
    </Card>
  );
};

export default OnboardingChecklist;
