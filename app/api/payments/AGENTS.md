# app/api/payments/ — 결제 API

루트: [../../../AGENTS.md](../../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

## 현행 (PayApp)
| 라우트 | 하는 일 |
| --- | --- |
| `payapp/orders` (POST) | 주문 생성 → PayApp 폼 파라미터 반환. `redirectpay=1`, `skip_cstpage=y`, `returnurl`/`redirecturl` = `/api/payments/payapp/return?order=…` |
| `payapp/orders/[orderId]` (GET) | 주문 상태(버튼이 2초마다 폴링) |
| `payapp/feedback` (POST) | **PayApp 서버 통보 — 결제 완료의 유일한 근거.** `verifyFeedback` 해시 검증 → `complete_payapp_order` |
| `payapp/return` (GET·POST) | 팝업 복귀. 303으로 `/charge/success?order=`(형식 `pa_[0-9a-f]{32}`만) |
| `history` | 내 결제 내역 |

## 규칙
- 주문 API는 `PLANS`에서 구매 가능한 플랜을 고르고 DB `plans`와 가격을 대조한다. 지급량은 DB의 `monthly_credits`를 사용한다. 화면 크레딧과의 일치 검사는 아직 없다.
- 관리자 플랜과 활성 이용권은 주문 생성 시 409로 거절한다. 동시 결제로 DB가 `needs_refund`를 반환하면 통보 라우트가 전액 취소를 시도한다. 실패 로그는 운영자가 확인한다.
- 전액·부분 취소 통보는 `cancel_payapp_order`가 처리한다. 해당 결제에 연결된 이용권을 종료하고 남은 유료 크레딧을 회수한다.
- 키 4개나 HTTP(S) `APP_URL`이 누락되면 주문 생성·통보는 503이다. 주문 생성은 `paymentsOpenFor`도 확인한다. 키 값은 로그에 남기지 않는다.
- 도메인 규칙 전체: `lib/payments/AGENTS.md`.
