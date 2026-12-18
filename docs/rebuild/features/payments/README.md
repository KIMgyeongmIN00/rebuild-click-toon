# 결제·크레딧

PayApp 주문과 이용권을 관리한다. 활성 이용권이 있으면 주문을 거절하고, 취소 시 해당 이용권과 잔여 유료 크레딧을 회수한다. 주문 API는 가격만 대조하므로 화면과 DB의 월 크레딧 차이를 막는 작업이 남았다.

[관련 코드와 적용 규칙](../../../../lib/payments/AGENTS.md) · [전체 문서 색인](../../README.md)

## 설계·이력·검증

- [PayApp 결제 열기 (1개월 이용권)](payapp-setup.md)
- [상세 작업 기록](todo-details.md)
- [생성 빈도와 품질 재시도 한도](../generation/generation-limits.md)

- [서버·화면의 책임 점검](../../common/todo-details.md#서버프론트-책임-분리-점검)
