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

## 레거시 — 확장하지 않는다
`confirm`(Toss 승인), `orders`(Toss 주문), `inicis/prepare`·`inicis/return`(KG이니시스 심사용 테스트 상점).

## 규칙
- 가격·크레딧은 서버 정의(`lib/payments`)에서만 가져온다.
- 이용 중 재결제는 DB가 자동 전액 취소한다. 라우트에서 따로 막지 않는다.
- 키 4개가 없으면 503. 키 값은 로그에 남기지 않는다.
- 도메인 규칙 전체: `lib/payments/AGENTS.md`.
