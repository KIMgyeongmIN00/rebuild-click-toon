# app/(app)/pricing/ — 요금제 · 결제 진입점

루트: [../../../AGENTS.md](../../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

결제 진입점은 이 화면 하나다(`/charge`는 여기로 리다이렉트).

## 규칙
- 페이지는 빌드 때 만들고 하루에 한 번 다시 만든다(`revalidate = 86400`). 쿠키·세션·DB를 읽지 않는다. 검색엔진에 보이는 플랜·가격 문구는 모두 이 정적 HTML에 있다.
- 버튼 상태는 `PlanAction`(`components/payments`)이 `GET /api/payments/payapp/status`로 묻는다. 결제 공개 여부는 서버의 `paymentsOpenFor(payAppConfig(), email)`(`lib/payments/payapp.ts`)가 정한다.
- 활성 이용권이 있으면 그 상태를 보여 주고, 없으면 플랜마다 `PayAppButton`.
- 카드 문구: "N 크레딧 (포즈 생성 N/20회분)", 포즈 20·컨셉아트 10 크레딧 안내. 수치는 `lib/payments` 정의와 일치.
- 비로그인 결제 클릭 → `/login?next=/pricing`.

## 같이 바꿀 것
- 플랜·가격: `lib/payments/AGENTS.md`의 "같이 바꿀 것" 전체.
