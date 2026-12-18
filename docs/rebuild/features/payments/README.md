# 결제·크레딧

PayApp 주문과 이용권을 관리한다. 활성 이용권이 있으면 주문을 거절하고, 취소 시 해당 이용권과 잔여 유료 크레딧을 회수한다. 0025 적용 후 주문 시 가격과 지급량을 고정하고 결제 통지에서 해당 주문의 지급량을 사용한다. 운영 반영 여부와 별개로 [격리 DB와 화면 검수 결과](../../common/sprint-EF.md)를 기록했다.

[관련 코드와 적용 규칙](../../../../lib/payments/AGENTS.md) · [전체 문서 색인](../../README.md)

## 설계·이력·검증

- [PayApp 결제 열기 (1개월 이용권)](payapp-setup.md)
- [상세 작업 기록](todo-details.md)
- [생성 빈도와 품질 재시도 한도](../generation/generation-limits.md)

- [서버·화면의 책임 점검](../../common/todo-details.md#서버프론트-책임-분리-점검)
