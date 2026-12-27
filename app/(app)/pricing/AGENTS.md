# app/(app)/pricing/ — 요금제 · 결제 진입점

루트: [../../../AGENTS.md](../../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

결제 진입점은 이 화면 하나다(`/charge`는 여기로 리다이렉트).

## 규칙
- `force-dynamic`. 플랜·가격·무료 횟수는 방문마다 DB에서 읽어 HTML에 넣는다. 관리자가 가격을 바꿀 수 있고 재검증 캐시(`open-next.config.ts`)가 없어 미리 만들어 두지 않는다.
- 버튼 상태는 `PlanAction`(`components/payments`)이 `GET /api/payments/payapp/status`로 묻는다. 결제 공개 여부는 서버의 `paymentsOpenFor(payAppConfig(), email)`(`lib/payments/payapp.ts`)가 정한다.
- 활성 이용권이 있으면 그 상태를 보여 주고, 없으면 플랜마다 `PayAppButton`.
- 카드의 가격·지급량·포즈 생성 가능 횟수와 구매 확인 문구는 `readPlanCatalog`에서 가져온다. 판매 목록 검증 실패 시 결제 버튼을 숨긴다.
- 비로그인 결제 클릭 → `/login?next=/pricing`.

## 같이 바꿀 것
- 플랜·가격: `lib/payments/AGENTS.md`의 "같이 바꿀 것" 전체.
