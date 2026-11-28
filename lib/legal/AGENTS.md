# lib/legal/ — 사업자 정보 · 약관 · 동의

상위: [../AGENTS.md](../AGENTS.md) · 루트: [../../AGENTS.md](../../AGENTS.md)

## 파일

| 파일 | 하는 일 |
| --- | --- |
| `business.ts` | 상호·대표·사업자번호·연락처·이메일 등 **사업자 정보의 단일 출처**. 푸터·약관·환불 정책이 참조 |
| `agreements.ts` | 필수 동의 항목·버전. 동의가 없으면 `proxy.ts`가 `/auth/consent`로 보낸다 |

## 문서 화면 (`app/(app)/policy/*`)

| 경로 | 내용 | 맞춰야 할 것 |
| --- | --- | --- |
| `terms` | 이용약관(제2조 무료 생성·크레딧 정의, 제6조 무료 생성) | `lib/payments/AGENTS.md`의 규칙 |
| `refund` | 환불 정책 | DB `payapp_refund_quote`(0007)와 계산식이 같아야 함 |
| `privacy` | 개인정보 처리방침 | 실제 수집 항목, 위탁사(Supabase·Cloudflare·OpenAI·PayApp·Mixpanel 등) |
| `cookies` | 쿠키 정책 표 | `lib/analytics`, `components/cookie-consent.tsx`의 실제 쿠키·저장소 |
| `photo` | 사진 처리 안내 | `app/api/reference-pose`의 실제 처리 |

렌더러는 `components/legal/policy-document.tsx`(섹션 배열 → 문서). 모든 정책 페이지는 비로그인 공개.

## 규칙

- 약관·정책 변경은 **사용자 결정 사항**이다. 법적 판단이 필요한 문구는 초안을 제안하고 확정은 사용자에게 받는다.
- 법령 조항을 인용할 때는 파일 상단 주석에 근거 법령을 적는다(환불 정책처럼).
- 금액·크레딧 수치는 코드 상수를 직접 쓰지 않고 문장으로 쓰되, 바뀌면 함께 고친다.
- 상호 정식 표기는 아직 확인 중(TODO 참고). 임의로 바꾸지 않는다.

## 같이 바꿀 것

- 서비스 규칙이 바뀌면: terms, refund, `public/llms.txt`, `components/home/home-faq.tsx`, 홈 JSON-LD.
