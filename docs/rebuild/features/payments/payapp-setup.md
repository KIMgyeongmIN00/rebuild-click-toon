# PayApp 결제 열기 (1개월 이용권)

코드는 `main`에 들어가 있고, 키 4개가 모두 있을 때만 결제가 열린다(`lib/payments/payapp.ts`의 `payAppConfig()`). 키가 없으면 `/charge`는 "결제 준비 중", 주문·통보 API는 503이다.

## 흐름

1. `/charge` "결제하기" → `POST /api/payments/payapp/orders`가 서버 요금표 가격으로 `payment_orders`(provider `payapp`, `pending`)를 만들고 payapp-lite 파라미터를 돌려준다.
2. 같은 탭이 PayApp 결제창으로 이동 → 끝나면 `/charge/success?order=…`로 돌아와 주문 상태를 2초마다 확인한다.
3. PayApp → `POST /api/payments/payapp/feedback`: 판매자 ID · 연동 KEY · 연동 VALUE · `hash = sha256(userid + responsedate + 결제 KEY)`와 주문 금액을 확인한 뒤 `complete_payapp_order`가 주문 완료 + 플랜 1개월 + 월 크레딧을 한 트랜잭션으로 처리한다(재전송해도 한 번만). 응답 본문은 `SUCCESS`.
4. 취소 통보(`pay_state` 8·9·32·64 등)는 주문을 `canceled`로 기록한다. 결제 후 취소된 주문의 플랜·크레딧 회수는 운영자가 판단한다(로그 `paid order canceled`).

## 키가 오면 할 일

1. PayApp 판매자 사이트 → 설정 탭에서 4개 값을 확인해 `.env.rebuild.input`에 넣는다(채팅에 붙여 넣지 않는다).
   ```
   REBUILD_PAYAPP_USERID=판매자 아이디
   REBUILD_PAYAPP_LINKKEY=연동 KEY
   REBUILD_PAYAPP_LINKVAL=연동 VALUE
   REBUILD_PAYAPP_REQUESTKEY=결제 KEY
   ```
2. 운영 Worker 시크릿 등록: `bash scripts/set-payapp-secrets.sh` (값은 출력하지 않는다). 재배포 없이 바로 적용된다.
3. 로컬에서 시험하려면 `.env.local`에 `PAYAPP_USERID`·`PAYAPP_LINKKEY`·`PAYAPP_LINKVAL`·`PAYAPP_REQUESTKEY`를 같은 값으로 넣는다. PayApp 통보는 공개 주소로만 오므로 결과 처리 시험은 운영(`app.clicktoon.site`)에서 한다.
4. 실제 결제 시험: PayApp에는 테스트 모드가 없다. 실제 카드로 결제 → `/charge/success`에서 "결제가 완료됐어요", 마이페이지 플랜 · 크레딧 확인 → PayApp 판매자 사이트에서 취소 → 주문 `canceled` 확인. 금액은 Basic 39,000원을 쓰거나, 1,000원 숨김 테스트 플랜을 잠깐 만든다(PayApp 최소 1,000원).
5. 판매 전: 1개월 이용권 기준 이용약관 · 환불 정책 문구 정리(PG 심사 항목).

## 남은 결정

- 이용 중 같은 플랜을 다시 사면 지금은 결제 시점부터 1개월로 다시 잡는다(남은 기간 미합산).
- 정기결제(PayApp `rebillRegist`)는 1개월 이용권 다음 단계.
- 결제 후 취소 시 플랜 · 크레딧 자동 회수 여부.

DB: `supabase/bootstrap/0006_payapp_orders.sql` (+ `_verify.sql`).
