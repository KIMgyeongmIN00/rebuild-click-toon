# app/api/reference-pose/ — 사진 → 포즈 추정

루트: [../../../AGENTS.md](../../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

| 파일 | 하는 일 |
| --- | --- |
| `route.ts` | 업로드 사진 → 관찰(observe) → 추정(estimate) → 인물별 포즈 |
| `observation.ts` | 1단계 관찰 프롬프트·파싱 |
| `few-shot.ts` | 예시 포즈 묶음 |

## 규칙
- 로그인 필수. 분석 횟수는 `reserve_reference_pose_analysis` RPC로 예약.
- **모든 결과**(ok·no_person·no_pose·error)를 `recordReferencePoseUsage`(`lib/pose/reference-pose-usage.ts`)로 기록(토큰·소요 시간). 기록 실패가 응답을 막지 않는다.
- AI가 돌려준 관절·각도는 `lib/pose` 검증을 거친 뒤 반환.
- 사진 저장 범위는 `/policy/photo`와 일치.
- 테스트: `scripts/test-reference-pose-*.cjs`(사용량 기록 모듈은 스텁).
