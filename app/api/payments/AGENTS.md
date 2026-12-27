# app/api/payments/ — 결제 API

루트: [../../../AGENTS.md](../../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

## 현행 (PayApp)
| 라우트 | 하는 일 |
| --- | --- |
| [plans](plans/AGENTS.md) (GET) | 공개 판매 목록·생성 단가·표시 버전 |
| `payapp/orders` (POST) | `replaces`가 있으면 앞 주문의 미결제 요청을 PayApp에서 먼저 취소하고, 안 되면 409 `PREVIOUS_PAYMENT`. 주문 생성 → PayApp 폼 파라미터 반환. `redirectpay=1`, `skip_cstpage=y`, `returnurl`/`redirecturl` = `/api/payments/payapp/return?order=…` |
| `payapp/status` (GET) | 요금제 버튼 상태: 로그인 여부, 결제 공개 여부, 이용 중인 이용권(이름·종료일). 비로그인도 호출한다 |
| `payapp/orders/[orderId]` (GET) | 주문 상태(버튼이 2초마다 폴링) |
| `payapp/feedback` (POST) | **PayApp 서버 통보 — 결제 완료의 유일한 근거.** `verifyFeedback` 해시 검증 → `complete_payapp_order` |
| `payapp/return` (GET·POST) | 팝업 복귀. 303으로 `/charge/success?order=`(형식 `pa_[0-9a-f]{32}`만) |
| `history` | 내 결제 내역 |

## 규칙
- 0025부터 주문 API는 `create_payapp_order`로 표시 버전과 판매 조건을 한 트랜잭션에서 대조한다. 가격·지급량·생성 단가·이름 변경은 409다. 통지는 주문 금액을 검증하고 저장한 수량을 지급한다.
- 관리자 플랜과 활성 이용권은 주문 생성 시 409로 거절한다. 동시 결제로 DB가 `needs_refund`를 반환하면 통보 라우트가 전액 취소를 시도한다. 중복 통지는 `refund_pending`을 반환한다. 운영자는 취소 확인 전인 `failed`와 `PLAN_ALREADY_ACTIVE` 조합을 대사한다.
- 전액·부분 취소 통보는 `cancel_payapp_order`가 처리한다. 해당 결제에 연결된 이용권을 종료하고 남은 유료 크레딧을 회수한다.
- 키 4개나 HTTP(S) `APP_URL`이 누락되면 주문 생성·통보는 503이다. 주문 생성은 `paymentsOpenFor`도 확인한다. 키 값은 로그에 남기지 않는다.
- 지급·취소·자동 환불·주문 생성 실패는 `logFailure`로 남기고 `lib/observability/failures.ts`에 등록한다. DB 오류 문구, 주문·거래 번호는 로그에 넣지 않고 오류 코드만 남긴다. 서명 검증 실패는 누구나 일으킬 수 있어 Worker 로그에만 남긴다.
- 도메인 규칙 전체: `lib/payments/AGENTS.md`.
