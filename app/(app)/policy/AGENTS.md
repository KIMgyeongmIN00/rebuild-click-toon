# app/(app)/policy/ — 법정 고지 문서

루트: [../../../AGENTS.md](../../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

terms · privacy · refund · cookies · photo. 렌더러는 `components/legal/policy-document.tsx`(섹션 배열 → 문서).

## 규칙
- **반드시 비로그인 공개**(www 랜딩 푸터와 앱의 결제 확인창·요금제·가입 화면 링크에서 누구나, PG 심사도 계정 없이 본다. 앱에는 푸터가 없다).
- 문구 변경은 사용자 결정. 법적 판단이 필요한 문구는 초안만 제안한다.
- 파일 상단 주석에 근거 법령과 맞춰야 할 코드(예: refund ↔ `payapp_refund_quote`)를 적는다.
- 문구를 바꾸면 `lib/i18n/messages/policy.en.json`·`policy.ja.json`의 키와 번역도 함께 바꾼다. 시행일도 키다. 빠지면 `scripts/test-i18n.cjs`가 실패한다.
- 사업자 정보는 `lib/legal/business.ts`의 `BUSINESS`만 쓴다.

| 문서 | 맞춰야 할 것 |
| --- | --- |
| `terms` | 캐릭터 공유(제4·8조의2·9조, 처리방침 1·2항) ↔ `components/characters/share-panel.tsx`, DB 0038, 내 그림체 업로드 권한(제8·9조) ↔ `components/my-styles/style-form.tsx`, 무료 생성·크레딧 정의(제2조), 무료 생성(제6조) ↔ `lib/payments`, 공개 작품 제목 노출(제8조) ↔ `lib/server/feed.ts`의 `publicTitles`, 서비스 내부 재사용 한 문장(제8조; 화면 안내·별도 활용 안내 페이지는 두지 않기로 결정, 2026-12-10) |
| `refund` | 계산식 ↔ DB `payapp_refund_quote`(0007) |
| `privacy` | 탈퇴 뒤 1년 보관 항목(제2항, 약관 제4조·`delete-account.tsx`와 함께) ↔ DB 0026, 실제 수집 항목(내 그림체 0036, 만족도 조사 0035, 결과 평가 0033 포함), 위탁사(Supabase·Cloudflare·OpenAI·PayApp·Mixpanel·Sentry 등). Sentry 항목은 `lib/observability/sanitize.ts`의 허용 목록과 맞춘다 |
| `cookies` | `lib/analytics`, `lib/observability`, `components/cookie-consent.tsx`의 실제 쿠키·저장소 |
| `photo` | `app/api/reference-pose`의 실제 처리 |

## 같이 바꿀 것
- 서비스 규칙 변경 시: terms, refund, `app/landing/faq.tsx`(www FAQ와 그 JSON-LD). 요금제·앱 홈·`llms.txt`의 숫자는 DB를 읽는다(`docs/rebuild/common/2026-12-27-service-policy.md`). www 소개의 가격대는 `lib/payments/monthly-plans.ts` 값이라 판매 가격을 바꾸면 함께 고치고 다시 배포한다.
