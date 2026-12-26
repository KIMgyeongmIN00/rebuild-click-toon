# PayApp 결제 열기 (1개월 이용권)

2026-12-16에 저장소 코드와 SQL을 대조했다. 운영 시크릿과 실결제 상태는 확인하지 않았다.

## 흐름

1. `/charge`는 `/pricing`으로 이동한다. [요금제 화면](<../../../../app/(app)/pricing/page.tsx>)은 결제 설정과 공개 범위를 확인한다. 비로그인 사용자가 결제하기를 누르면 로그인으로 보내고, 활성 이용권이 있으면 만료일을 표시한다.
2. [결제 버튼](../../../../components/payments/payapp-button.tsx)은 동의 후 팝업을 먼저 연다. 팝업이 차단되면 같은 탭을 쓴다. [주문 API](../../../../app/api/payments/payapp/orders/route.ts)는 관리자 플랜과 활성 이용권을 409로 거절한다. 0025 적용 후 판매 목록의 버전을 DB와 대조하고 가격과 월 지급량을 `pending` 주문에 고정한다. 가격·수량·생성 단가·플랜 이름 변경은 409로 재확인을 요청한다.
3. [서버 통보](../../../../app/api/payments/payapp/feedback/route.ts)에서 판매자 정보와 해시를 검증한다. 결제 전에 오는 `pay_state=1`에는 회원·주문·금액이 맞을 때만 `SUCCESS`로 답하고, 아니면 결제를 막는다(0027). 결제 완료 통보를 받으면 `complete_payapp_order`가 금액을 확인하고 주문 완료, 1개월 이용권 활성화, 주문에 저장한 크레딧 지급을 한 번만 처리한다. [0025 검증 기록](../../common/sprint-EF.md)에서 중복 지급 및 취소 대사 절차를 확인한다.
4. 대기 화면은 주문 상태를 2초마다 확인한다. PayApp 복귀 요청은 `/api/payments/payapp/return`에서 303으로 `/charge/success?order=…`에 전달한다. 복귀 화면도 서버 주문 상태로 결과를 표시한다.

## 중복 결제와 취소

- '결제창 다시 열기'는 앞 주문의 미결제 요청을 PayApp에서 취소한 뒤 새 주문을 만든다(0027). 취소가 거절되면 새 주문 없이 앞 주문을 계속 확인한다.
- 두 주문이 동시에 결제되면 DB는 뒤늦게 처리한 주문을 실패로 기록하고 `needs_refund`를 반환한다. 통보 라우트가 전액 취소를 시도한다. `auto refund failed` 로그가 남으면 운영자가 수동 환불 여부를 확인해야 한다.
- 전액·부분 취소 통보를 받으면 `cancel_payapp_order`가 주문을 `canceled`로 기록한다. 결제한 주문이 현재 이용권에 연결돼 있으면 무료 플랜으로 전환하고 남은 유료 크레딧을 회수한다.
- [0006 주문](../../../../supabase/bootstrap/0006_payapp_orders.sql) 이후 [0007 이용권 규칙](../../../../supabase/bootstrap/0007_paid_plan_rules.sql)이 완료·취소 함수를 갱신했다. [이용약관 제7조](<../../../../app/(app)/policy/terms/page.tsx>)와 [환불 정책](<../../../../app/(app)/policy/refund/page.tsx>)에도 1개월 이용권 기준이 반영돼 있다.

## 설정과 검증

1. [결제 설정](../../../../lib/payments/payapp.ts)에 `PAYAPP_USERID`, `PAYAPP_LINKKEY`, `PAYAPP_LINKVAL`, `PAYAPP_REQUESTKEY`와 HTTP(S) 주소인 `APP_URL`이 필요하다. 설정이 빠지면 요금제 화면은 ‘결제 준비 중’을 표시하고 주문 생성·통보 API는 503을 반환한다.
2. `PAYAPP_OPEN=all`이면 전체 공개하고 그 외에는 `PAYAPP_TESTERS`에 등록된 계정만 허용한다. 공개 범위는 주문 생성 시 다시 확인한다.
3. 로컬 설정은 `.env.local`에 넣는다. 운영 설정은 사용자가 `.env.rebuild.input`에 `REBUILD_` 접두사를 붙인 PayApp 키와 필요한 테스터 목록을 넣은 뒤 승인한 경우에만 `bash scripts/set-payapp-secrets.sh`로 등록한다. [운영 설정 절차](../../../../scripts/AGENTS.md)를 따른다.
4. 로컬에서는 `node --test scripts/test-payapp.cjs`로 검증한다. 실결제와 취소는 사용자가 직접 진행한다. 공개 통보 주소에서 처리된 주문 상태, 마이페이지 이용권과 잔액, 취소 후 해당 이용권 종료와 잔액 회수를 함께 확인한다.

정기결제 도입 시점 등 [남은 결정](todo-details.md#payapp-결제)은 상세 작업 기록에서 관리한다.
