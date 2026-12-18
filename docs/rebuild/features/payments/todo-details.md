# 상세 작업 기록

## PayApp 결제

적은 날: 2026-11-27

- [ ] 정기결제(rebill) 도입 시점
- [ ] 상호 정식 표기 확인 (`lib/legal/business.ts`의 "헤v브")
- [ ] 결제 내역에 결제 수단 코드(예: `15`)를 이름으로 표시

## 이용권 정보 위치

적은 날: 2026-12-02

2026-12-16 대조 결과 [0004의 세 유료 플랜](../../../../supabase/bootstrap/0004_plans_and_daily_credits.sql)과 [화면 상수](../../../../lib/payments/monthly-plans.ts)의 이름·가격·월 크레딧은 일치한다. 운영 DB 값은 확인하지 않았다. [주문 API](../../../../app/api/payments/payapp/orders/route.ts)는 월 크레딧을 DB에서 가져온다.

- [ ] **우선 확인할 불일치 위험** — 주문 API는 가격이 다르면 결제를 막지만 월 크레딧은 비교하지 않는다. 가격이 같고 지급량만 다른 경우에도 안내량과 지급량이 달라지지 않도록 방지하고 테스트한다.
- [ ] **이중 기록:** 플랜 이름·가격·월 크레딧이 DB `plans`(`supabase/bootstrap/0004_plans_and_daily_credits.sql`)와 `lib/payments/monthly-plans.ts`에 같이 있다. 가격을 바꾸려면 두 곳을 고치고 배포해야 한다
- [ ] **화면이 코드 상수를 읽음:** 요금제 페이지, 홈, 마이페이지 플랜 패널, 결제 완료 페이지가 DB가 아닌 `PLANS` 상수로 이용권을 보여준다. 설명 문구(`summary`)는 DB에 없다
- [ ] **구매 가능 목록이 코드에 있음:** 주문 API가 어떤 플랜을 살 수 있는지를 코드 목록으로 정한다. DB에만 플랜을 추가하면 결제가 안 된다
- [ ] **생성 비용 중복:** DB 함수 `generation_credit_cost`(포즈 20·컨셉 10)가 기준인데, [요금제 페이지](<../../../../app/(app)/pricing/page.tsx>)와 [마이페이지 플랜 패널](../../../../components/account/plan-panel.tsx)의 "포즈 생성 N회분"은 코드에서 `credits / 20`으로 따로 계산한다
- [x] **옛 코드:** 쓰지 않던 Toss·KG이니시스 심사용 결제 코드(`lib/payments/plans.ts`·`packs.ts`·`toss.ts`·`inicis-review*.ts`, `app/api/payments/confirm`·`orders`·`inicis/*`)와 임시 원가 추정 `lib/credits/cost.ts`를 지웠다. 옛 주문의 이름 표시는 결제 내역 패널에 남겼다 (2026-12-02 처리)
- [ ] 위 항목을 보고 기준을 어디에 둘지 결정한다. 예: DB를 단일 기준으로 두고 화면이 읽어 오게 할지, 코드 상수를 기준으로 두고 DB와 맞는지 검사만 할지. 문구·정렬·노출 여부를 DB에 둘지도 함께 정한다
