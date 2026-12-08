[루트 AGENTS.md](../../../AGENTS.md)

# app/api/reference-pose/ — 사진 → 포즈 추정

| 파일 | 하는 일 |
| --- | --- |
| `route.ts` | 업로드 사진 → 관찰(observe) → 추정(estimate) → 인물별 포즈 |
| `observation.ts` | 1단계 관찰 프롬프트·파싱 |
| `few-shot.ts` | 예시 포즈 묶음 |
| `[id]/feedback/route.ts` | 분석 결과 평가(`PUT`, 본인 기록만, 남의 ID는 404) |

## 규칙
- 로그인 필수. 분석 횟수는 `reserve_reference_pose_analysis` RPC로 예약.
- **모든 결과**(ok·no_person·no_pose·error)를 `recordReferencePoseUsage`(`lib/pose/reference-pose-usage.ts`)로 기록(토큰·소요 시간). 기록 실패가 응답을 막지 않는다.
- 관찰·추정 각각의 OpenAI 호출과 재시도를 공통 DB 로그에 같은 trace ID로 기록한다. 사진 바이트와 관찰·추정 원문은 로그에 저장하지 않는다.
- AI가 돌려준 관절·각도는 `lib/pose` 검증을 거친 뒤 반환.
- 몸이 향한 방향은 `camera.azimuthDegrees`·`facingDegrees`로만 전한다. 골반(`root`) yaw는 버린다 — 남기면 방향이 두 번 들어가 뒷모습이 정면으로 바뀐다.
- 구도용 `screen.headTop`·`head`·`pelvis`·`feet`(이미지 비율 좌표, 잘린 점은 프레임 밖 추정값)와 `camera.lens`를 받는다. 형식이 틀린 좌표는 빼고 자세는 그대로 돌려준다.
- 사진 저장 범위는 `/policy/photo`와 일치.
- 유사 포즈 예시 검색(`PHOTO_POSE_RAG`, 정확히 `"true"`일 때만, 기본 꺼짐): 관찰 단계가 인물별 `poseKey`(고정 어휘)를 더 내고, `lib/rag/pose-example-search.ts`가 4초 예산 안에서 예시를 골라 추정 프롬프트의 고정 예시 자리에 넣는다. `poseKey`는 추정 관찰 JSON에서 뺀다. 검색은 실패·시간 초과·0020 미적용이면 고정 예시 전체로 돌아가고 분석 성공·횟수 예약에 영향을 주지 않는다. 꺼짐이면 프롬프트가 바이트 단위로 기존과 같고 추가 호출이 없다(`scripts/fixtures/reference-pose-prompts-off.json`). 사진·관찰 원문은 저장·색인하지 않는다.
- 결과 피드백(0021): 성공한 분석마다 서버가 소유자·검색 결과 코드·채택 예시 수만으로 행을 만들고 그 ID만 `x-result-feedback-id` 헤더로 돌려준다(본문은 엄격한 모양 그대로). 사진·관찰 원문·포즈는 저장하지 않는다. 기록은 1.5초 안에 끝나지 않거나 실패·0021 미적용이면 건너뛰고 분석 응답은 같다.
- 테스트: `scripts/test-reference-pose-*.cjs`(사용량 기록 모듈은 스텁), `scripts/test-result-feedback.cjs`.

## 같이 바꿀 것
- 사진→포즈 기능 변경: [AI 품질 고도화](../../../docs/rebuild/ai-refinement.md)와 [사진 자세 카메라 개선 기록](../../../docs/rebuild/features/photo-pose/refinement-log.md)을 함께 갱신.
