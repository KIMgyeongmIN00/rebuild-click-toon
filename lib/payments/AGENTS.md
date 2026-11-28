# lib/payments/ — 결제 · 요금제 · 크레딧

상위: [../AGENTS.md](../AGENTS.md) · 루트: [../../AGENTS.md](../../AGENTS.md)

이 문서는 `lib/payments/`와 `lib/quota.ts`, 관련 화면(`/pricing`, `/charge/*`, 마이페이지 패널)을 함께 다룬다. 돈이 걸린 판단은 전부 DB RPC에 있다.

## 사용자에게 보이는 규칙

- **무료 생성**: "무료 생성 10회". 내부 free 버킷 최대 10, 1회 쓰면 그 1회가 24시간 뒤 회복. "크레딧"이라 부르지 않는다.
- **크레딧**: 유료 이용권에서만 쓰는 재화. 포즈 생성 20, AI 컨셉아트 10. 무료 생성이 남아 있으면 그것부터 쓴다.
- **1개월 이용권**(Basic·Pro·Studio): 결제 즉시 크레딧 지급, 자동 갱신 없음, 기간 종료 시 소멸. 이용 중 재결제는 자동 전액 취소.
- 환불: 7일 이내 미사용 전액, 그 뒤엔 남은 크레딧 비율(`payapp_refund_quote`).

## DB 기준 (코드보다 우선)

| RPC | 하는 일 |
| --- | --- |
| `generation_credit_cost(kind)` / `charge_generation_credit` | 차감액(pose 20, concept 10)과 버킷 선택 (0010) |
| `credit_status` | 잔액·`cost`·`conceptCost`·플랜 |
| `complete_payapp_order`, `cancel_payapp_order`, `active_paid_order` | 주문 완료·취소·활성 이용권 |
| `payapp_refund_quote` | 환불 금액 (0007) |
| `credit_topup`, `credit_refund` | 지급·반환 |

## PayApp 흐름

1. `/pricing`의 `PayAppButton`(`components/payments/payapp-button.tsx`). 클릭 즉시 **동기로 팝업**(480×760)을 연 뒤 `/api/payments/payapp/orders`로 주문 생성 → 팝업에 폼 제출. 팝업이 막히면 같은 창.
2. **iframe 금지** — 네이버페이가 깨진다.
3. 주문 파라미터: `redirectpay=1`(결제창 바로), `skip_cstpage=y`, `returnurl`/`redirecturl` = `/api/payments/payapp/return?order=…`.
4. **완료 판단은 `feedback` 서버 통보만**: `verifyFeedback` 해시 검증 → `complete_payapp_order`. return·success 화면은 표시용.
5. 버튼 쪽은 주문 상태를 2초마다 폴링, 완료되면 팝업 닫고 `/charge/success?order=`.
6. 공개 범위: `paymentsOpenFor()` + `PAYAPP_OPEN`(현재 `all`). 키 4개가 없으면 결제 닫힘. 설정 절차는 `docs/rebuild/payapp-setup.md`, `scripts/set-payapp-secrets.sh`.

## 파일

| 파일 | 상태 |
| --- | --- |
| `payapp.ts` | **현행.** 설정·서명 검증·취소 API (Server only) |
| `monthly-plans.ts`, `plans.ts` | 요금제 정의(가격·크레딧) |
| `../quota.ts` | 표시용: `CreditStatus`, `generationsLeft`, `balanceLabel`, `PRICE_NOTE` |
| `toss.ts`, `packs.ts`, `inicis-review*.ts`, `beta-disabled.ts` | **레거시**(Toss 테스트·이니시스 심사). 확장하지 않는다 |

## 같이 바꿀 것 (가격·크레딧·플랜 변경 시)

1. `supabase/bootstrap` 새 마이그레이션 + verify (차감·환불 함수).
2. `monthly-plans.ts`/`plans.ts`, `lib/quota.ts`.
3. 화면: `/pricing`, `components/account/*`, `components/nav.tsx`, 작업실 버튼 문구.
4. 법무: 약관(제2조·제6조), 환불 정책, `public/llms.txt`, 홈 FAQ, JSON-LD (`lib/legal/AGENTS.md`).
5. `docs/rebuild/generation-limits.md`, 테스트(`test-payapp.cjs`, `test-beta-quota.cjs`).
6. 실결제·환불 실행은 사용자가 한다. 에이전트는 실행하지 않는다.
