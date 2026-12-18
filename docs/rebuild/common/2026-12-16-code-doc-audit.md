# 현행 코드와 계획·TODO 대조

적은 날: 2026-12-16

기준 커밋은 `128dad5`다. 구현은 소스와 SQL, 배포 예정 설정은 [Wrangler 구성](../../../wrangler.jsonc), 과거 DB 적용 여부는 [적용 기록](../../../supabase/bootstrap/AGENTS.md)으로 구분했다. 운영 DB와 배포본은 이번에 조회하지 않았다. 아래 순위는 돈·공개 범위에 미치는 영향과 잘못된 작업을 다시 실행할 위험을 기준으로 제안한다.

## 먼저 해결할 차이

| 순위 | 문서와 구현 사이의 차이 | 완료 조건 |
| --- | --- | --- |
| P0 | [전환 계획](../../refactor/README.md)은 실패와 환불의 동시 처리를 요구한다. [실패 처리](../../../lib/generation/finalize.ts)와 [회수](../../../app/api/jobs/reap/route.ts)는 실패 상태 기록 뒤 별도로 `credit_refund`를 호출한다. 중간에 중단되면 반환이 누락될 수 있다. | 상태 기록 직후 중단·중복 전달·완료 경합을 재현한다. 실제 차감이 있는 실패 건만 한 번 복원하고 누락을 대사할 수 있어야 한다. [발행 보장](todo-details.md#성능-측정아키텍처)과 별개로 검증한다. |
| P0 | [공개 이미지](../../../lib/feed/public-images.ts)의 브라우저 캐시 설정은 300초다. [이전 운영 관측](../features/rag/2026-12-07-r2-only-storage.md#발견한-것)은 14,400초다. 엣지 적중 시 공개 여부를 다시 확인하지 않는다. | 같은 배포에서 원본 응답과 엣지 적중 응답의 헤더를 비교하고, 비공개 전환·프로필 교체·삭제 후 기존 URL이 열리는 시간을 확인해 허용 기간과 제거 방식을 정한다. |
| P0 | 2026-12-10 결정은 비공개 전환·삭제 후에도 예시를 계속 쓰는 방향이다. [약관 제8조](<../../../app/(app)/policy/terms/page.tsx>)에는 내부 재사용 문구가 있다. [0020 검색 함수](../../../supabase/bootstrap/0020_pose_examples.sql)는 공개 작품 또는 이미지 포함 공개 자세에 연결된 작품을 공유하며, 그 외 비공개 작품은 본인만 조회한다. 생성 행 삭제 시 예시도 삭제된다. | 본인·타인·공개 연결 해제·작품 삭제·탈퇴별 기대 결과와 보관 범위를 정하고 [검색 검증](../features/photo-pose/2026-12-08-pose-example-rag-plan.md)에 반영한다. 현행 권한·삭제 규칙은 유지했다. |
| P1 | [디자인 개편](../../../DESIGN.md#9-개편-적용-현황)은 화면 수정 때 코드를 맞추는 기준이다. 공통 UI의 둥글기와 Geist 글꼴이 목표와 다르며 확인 창은 일부만 개별 적용했다. | [동기화 목록](../features/design-system/README.md#개편-동기화)에 따라 공통 UI부터 수정하고 PC·390px의 줄바꿈·초점·선택 상태를 검증한다. |
| P1 | [주문 API](../../../app/api/payments/payapp/orders/route.ts)는 가격만 대조하고 지급량은 DB에서 읽는다. [표시값](../../../lib/payments/monthly-plans.ts)과 초기 SQL은 현재 일치하지만 지급량만 바뀌면 감지하지 못한다. | [이용권 정보](../features/payments/todo-details.md#이용권-정보-위치)의 기준을 정하고 가격이 같고 크레딧만 다른 사례를 테스트한다. |
| P1 | [사전 분석 실험](2026-12-05-ai-qa-backlog.md#구현-중-발견한-후속-과제)은 `facing`을 제안했고 저장소 설정은 `full`이다. [실행 코드](../../../lib/generation/run.ts)에서 분석 RAG는 전체 분석 경로에 의존한다. | 모드별 정면·측면·후면 품질과 비용·지연을 비교한다. 사진 예시 검색도 [별도 비교](../features/photo-pose/2026-12-08-pose-example-rag-plan.md)가 남았다. |

## 다시 실행할 필요가 없는 작업

- **DB** — 0015 탈퇴 큐, 0017 호출 장부, 0020 사진 예시, 0021 결과 평가는 적용 기록이 있다. 특히 0021은 당시 드라이런이 롤백되지 않았다. 적용 여부와 검증 결과를 구분한다.
- **이미지** — [탈퇴 처리](../../../lib/server/account-object-cleanup.ts)는 R2 매핑을 사용한다. [공개 URL 전환](../features/feed/2026-12-06-feed-image-privacy.md)은 끝났고 WebP 사본은 남았다.
- **생성** — [모델 전환](../features/generation/todo-details.md#이미지-모델-교체와-미사용-모델-정리)은 끝났다. 추가 구도 비교와 flare 원가표가 남았다.
- **화면** — [크레딧 공유 조회](../../../components/account/credits-panel.tsx), [인기 순위](../../../app/api/compositions/popular/route.ts), [작업실 조작](2026-12-08-request-checklist.md)은 구현돼 있다. [작업실 관절 범위](../features/pose-editor/ultimate-rig-joint-limits.md)를 사진 추정에 적용하는 일은 별도다.

## 결과 피드백

적은 날: 2026-12-16

- [x] [결과 평가](../../../components/result-feedback.tsx)와 [서버 기록](../../../lib/server/result-feedback.ts)을 구현했다.
- [x] [0021](../../../supabase/bootstrap/0021_result_feedback.sql)은 2026-12-09 운영 적용 기록이 있다.
- [ ] 배포본에서 평가가 활성화됐는지 확인한다.
- [ ] 사진·작업실·내 작품의 평가 저장과 취소, 관리자 집계를 확인한다.
- [ ] 제8조 내부 재사용 문구와 별도로 처리방침에 반영할 내용을 확인한다.
