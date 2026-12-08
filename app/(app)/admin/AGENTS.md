# app/(app)/admin/ — 관리자 화면

루트: [../../../AGENTS.md](../../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

`generations/`(생성 기록), `payments/`(주문·환불), [ai-usage/](ai-usage/AGENTS.md)(AI 호출 비용·토큰·입출력 메타데이터), `feedback/`(결과 평가를 대상(생성·사진 분석) × 검색 사용 여부별 건수·비율로, `result_feedback_summary`. 사용자 정보 없음, 평가 30건 미만은 "표본 적음").

## 규칙
- 각 페이지가 직접 `isAdmin(user)`(`lib/auth`)로 막는다. 새 관리자 페이지에도 반드시 넣는다.
- 환불 실행은 `app/api/admin/payments/[orderId]/refund`. 버튼은 만들 수 있지만 **실제 환불 실행은 사용자가** 한다.
- 다른 사용자 정보는 필요한 만큼만 표시(이메일 전체 노출 최소화).
