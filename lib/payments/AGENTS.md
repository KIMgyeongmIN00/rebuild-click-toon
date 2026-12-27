# lib/payments/ — 결제 · 요금제 · 크레딧 규칙

루트: [../../AGENTS.md](../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

아래 숫자는 현재 값이다. 값은 DB에서 바꾼다([위치와 절차](../../docs/rebuild/common/2026-12-27-service-policy.md)). 화면 코드에 숫자를 적지 않는다.

## 사용자에게 보이는 규칙
- **무료 생성**: "무료 생성 3회"(0032). 내부 free 버킷 최대 3, 1회 쓰면 그 1회가 24시간 뒤 회복. "크레딧"이라 부르지 않는다.
- **크레딧**: 유료 이용권 전용. 포즈 생성 20, AI 컨셉아트 10. 무료 생성이 남아 있으면 그것부터.
- **1개월 이용권**(Basic·Pro·Studio): 결제 즉시 지급, 자동 갱신 없음, 기간 종료 시 소멸. 활성 이용권이 있으면 주문을 거절한다. 동시 결제 시 두 번째 결제는 통보 라우트에서 전액 취소를 시도한다.
- 환불: 7일 이내 미사용 전액, 그 뒤 남은 크레딧 비율.

## DB 기준 (코드보다 우선)
| RPC | 하는 일 |
| --- | --- |
| `service_policy`, `current_service_policy` | 단가·회복 시간·시간당 횟수·다시 만들기 횟수(0031) |
| `generation_credit_cost(kind)`, `charge_generation_credit` | 차감액·버킷 선택 (0010) |
| `credit_status` | 잔액·`cost`·`conceptCost`·플랜 |
| `payapp_catalog`, `create_payapp_order` | 공개 판매 조건, 표시 버전 비교와 주문 생성(0025) |
| `complete_payapp_order`, `cancel_payapp_order`, `active_paid_order` | 주문 완료·취소·활성 이용권 |
| `payapp_refund_quote` | 환불 금액 (0007) |
| `credit_topup`, `credit_refund` | 지급·반환 |
| `check_payapp_request`, `record_payapp_notice` | 결제 전 확인(`pay_state=1`), 검증된 통지 기록(0027) |
| `begin_payapp_reopen`, `finish_payapp_reopen` | 다시 열기: 앞 주문을 막고 열린 거래번호 반환, 취소 확인 뒤 닫기(0027) |
| `find_payapp_orders`, `payapp_order_detail` | 관리자 주문 찾기와 사용량·통지 조회(0027) |

## 파일
| 파일 | 상태 |
| --- | --- |
| `payapp.ts` | **현행.** `payAppConfig`(키 4개와 HTTP(S) `APP_URL` 필요), `verifyFeedback`, `PAY_STATE`, `paymentsOpenFor`(`PAYAPP_OPEN`, 현재 `all`), `cancelPayment` |
| `monthly-plans.ts` | 지원 플랜·정렬·설명과 구버전 결제 조건 |
| `catalog.ts` | 공개 판매 목록 검증. 주문은 DB의 현재 가격·지급량을 확정하고 통지는 주문량만 지급 |
| `beta-disabled.ts` | `paymentUnavailable()` — 결제를 열 수 없을 때 503 |

설정 절차: `docs/rebuild/features/payments/payapp-setup.md`, `scripts/set-payapp-secrets.sh`.

## 같이 바꿀 것 (가격·크레딧·플랜 변경)
1. 값만 바꾸면 DB의 `plans`·`service_policy`만 고친다. 규칙이나 플랜 종류를 바꾸면 `supabase/bootstrap` 새 마이그레이션 + verify.
2. 플랜 종류·설명: `monthly-plans.ts`. 그 안의 가격은 구버전 주문 확인용이므로 바꾸지 않는다.
3. 화면은 DB 값을 따라간다. 문장 자체를 바꿀 때만 고친다.
4. 법무(숫자가 고정돼 있다): `app/(app)/policy/AGENTS.md`의 "같이 바꿀 것".
5. `docs/rebuild/features/generation/generation-limits.md`, `scripts/test-payapp.cjs`, `test-beta-quota.cjs`.
6. 실결제·환불 실행은 사용자가 한다.
