# components/payments/ — 결제 버튼

루트: [../../AGENTS.md](../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

`payapp-button.tsx` — PayApp 팝업 결제 흐름.

`plan-action.tsx` — 요금제 카드의 버튼. `paymentStatusQuery`(`lib/data/queries.ts`) 응답에 따라 "결제 준비 중", "이용 중", `PayAppButton` 중 하나를 보여 준다. 응답 전에는 비활성 버튼.

## 규칙
- 클릭 핸들러에서 **await 전에 동기로** `openPopup()`(480×760, 이름 `clicktoon-payapp`). 그 뒤 주문 생성 → 팝업에 폼 제출. 팝업이 막히면 `_self`로 제출.
- **iframe·모달 안에 결제창을 넣지 않는다** — 네이버페이가 깨진다.
- 대기 패널: 주문 상태 2초 폴링, 완료 시 팝업 닫고 `/charge/success?order=`. "결제창 다시 열기"는 `replaces`로 앞 주문을 넘겨 새 주문을 받는다. 같은 주문의 파라미터로 다시 제출하지 않는다. 교체하는 동안에는 폴링을 멈춘다.
- 비로그인: `/login?next=/pricing`.
- 성공 판단은 서버 상태뿐. 팝업이 닫혔다고 성공으로 보지 않는다.
