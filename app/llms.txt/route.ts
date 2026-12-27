import { readPlanCatalog } from "@/lib/payments/catalog";
import { priceNote } from "@/lib/quota";
import { BRAND_URL, SITE_URL } from "@/lib/seo/site";
import { readServicePolicy } from "@/lib/server/service-policy";

export const dynamic = "force-dynamic";

const number = (value: number) => value.toLocaleString("ko-KR");

/** Service summary for AI search. Prices and free uses come from the database. */
export async function GET() {
  const [policy, catalog] = await Promise.all([readServicePolicy(), readPlanCatalog()]);
  const paid = catalog
    ? `${catalog.plans.map((plan) => `${plan.name} ${number(plan.price)}원(${number(plan.credits)}크레딧)`).join(", ")}. ${priceNote(catalog)}`
    : "가격은 요금제 페이지에서 확인할 수 있습니다";
  return new Response(`# 클릭툰 (ClickToon)

> 클릭툰은 기본 포즈나 작가가 공유한 구도에 그림 스타일을 골라 내 캐릭터로 웹툰 한 컷을 만드는 AI 작화 도구입니다. 사진에서 구도를 가져오거나 3D 마네킹으로 직접 자세를 조정할 수도 있습니다.

- 서비스 소개: ${BRAND_URL}/
- 서비스 주소: ${SITE_URL}
- 대상: 웹툰·인스타툰 작가, 장면 초안이 필요한 크리에이터, 캐릭터 자세 참고 자료가 필요한 사람
- 무료 이용: 가입하면 무료 생성 ${policy.freeGenerations}회를 쓸 수 있고, 쓴 1회는 ${policy.freeReturnHours}시간 뒤 다시 채워집니다. 포즈 편집은 가입 없이 가능합니다.
- 유료 플랜(자동 갱신 없는 1개월 이용권, 부가세 포함): ${paid}

## 주요 페이지

- [소개](${BRAND_URL}/): 서비스 소개, 자주 묻는 질문
- [홈](${SITE_URL}/): 작가가 공유한 구도 피드
- [포즈 작업실](${SITE_URL}/workshop): 3D 마네킹 자세 편집, 사진에서 구도 가져오기, AI 장면 생성
- [요금제](${SITE_URL}/pricing): 무료 생성과 1개월 이용권 안내

## 정책

- [이용약관·개인정보 안내](${SITE_URL}/policy/terms)
- [환불 정책](${SITE_URL}/policy/refund)
- [사진 처리 안내](${SITE_URL}/policy/photo)
- [개인정보 처리방침](${SITE_URL}/policy/privacy)
- [쿠키 정책](${SITE_URL}/policy/cookies)
`, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600" } });
}
