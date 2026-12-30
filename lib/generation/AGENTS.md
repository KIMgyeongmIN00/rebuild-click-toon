루트: [../../AGENTS.md](../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

# lib/generation/ — 생성 실행

| 파일 | 하는 일 |
| --- | --- |
| `run.ts` | `runGeneration`: 레퍼런스 다운로드 → 선택적 시각 참고 검색 → 생성 전 분석 모드(`PRE_ANALYSIS_MODE`)에 따른 방향 블록·분석 → `buildPrompt` → 어댑터 → R2 우선 `results` 저장. `loadStyleImage`(`public/styles/ref`를 APP_URL로 10초 제한 fetch, 실패해도 진행) |
| `diagnosis.ts` | 관리자 화면용 판정: 단계, 실패 이유, 발송, 크레딧 반환. 실패 문구나 `last_error` 값을 새로 만들면 여기와 `scripts/test-generation-diagnosis.cjs`에 추가 |
| `finalize.ts` | 상태 전이. 비종료 상태에서만 진행(멱등), 실패 시 `fail_generation_atomic`(0022)에서 전이와 차감 반환을 함께 확정 |
| `characters.ts`, `figures.ts` | 장면에서 캐릭터 순서·피규어 정보 추출. 순서가 `[IMAGE 1..N]` |
| `usage.ts`, `estimated-cost.ts`, `provider-audit.ts` | 모델이 보고한 토큰, 추정 원가, 감사 기록(검증된 메타만) |
| `pre-analysis.ts` | QA-02 생성 전 분석. `PRE_ANALYSIS_MODE` = `off`(기본, 블록 없음) · `facing`(리그로 계산한 몸·머리 방향과 카메라 각도 블록만, 호출 없음) · `full`(분석 호출, 실패하면 facing 블록으로 대체). 옛 `PRE_ANALYSIS_ENABLED=true`는 full이다. 분석 호출(모델 `OPENAI_ANALYSIS_MODEL` → `OPENAI_POSE_MODEL` → 기본값), 20초 제한. 서버 검증(`validateSceneAnalysis`)이 피규어 번호·수, 리그 방향, 카메라 각도, 캡처 잘림을 스냅샷으로 고정한다. 절대 throw하지 않고 실패 사유를 `PreAnalysisRecord`로 남긴다 |
| `scene-facing.ts` | 리그 관절·회전·캡처 카메라로 몸(가슴)·머리 방향과 카메라 높이 각도를 결정적으로 계산 |
| `character-views.ts` | 장면에서 몸이 뒤를 보이면 그 캐릭터의 뒤 그림을 한 장 더 참고로 고른다. 옆 그림은 보내지 않는다(그림이 보는 쪽으로 방향이 뒤집혔다, 2026-12-30 실제 생성 비교). 없거나 읽지 못하면 앞 그림만으로 생성한다 |
| `image-format.ts` | 확장자는 응답 MIME으로 결정 |
| `title.ts` | 내 작품 제목 규칙(앞뒤 공백 제거, 한 줄, 40자, 빈 값은 null)과 0018 미적용 DB 판별. 클라이언트·서버 공용. 규칙을 바꾸면 `generations_title_check`도 새 마이그레이션으로. 공개 결과(비공개 아님)의 제목은 피드·상세·인기 차트·프로필 카드에 `제목 ?? 자동 이름`으로 보인다(`lib/server/feed.ts` `publicTitles`가 공개 결과만 배치 조회, 비공개 결과의 제목은 어떤 공개 응답에도 넣지 않는다) |

## 흐름 (전체)
요청 `app/api/generate` → `enqueue_metered_generation` → QStash(`lib/jobs`) → `app/api/jobs/run` → `runGeneration` → finalize. 멈춘 작업은 `app/api/jobs/reap`. 품질 재시도 `enqueue_quality_retry`(한도 `docs/rebuild/features/generation/generation-limits.md`).

## 규칙
- `PRE_ANALYSIS_RAG=true`이면 full 분석에 검증된 근접 JSON을 최대 두 건 붙인다. `GENERATION_RAG=true`이면 포즈 생성의 공용 구도 참고를 최대 한 장 붙인다. 코드에서 변수가 미설정이면 각 경로는 꺼지며 운영 서비스에서는 RAG가 활성화되어 있다(2026-12-09 사용자 확인). 켜져 있으면 `[rag] retrieval` 로그와 `audit.rag`에 결과를 남긴다. `audit.rag`·`audit.preAnalysis`는 실행 결과로만 전달되고 원문 그대로는 DB에 저장되지 않는다(`recordProviderAudit`이 제외). 완료 뒤 `jobs/run`이 결과 피드백용 요약(검색 켜짐, 결과 코드, 적용된 분석 예시 수, 참고 이미지 여부)만 `result_feedback`에 남긴다(`lib/server/result-feedback.ts`, 0021). [검색 규칙](../rag/AGENTS.md)
- 생성 전 분석은 생성 실패의 원인이 되면 안 된다. 분석이 실패하면 분석 없는 프롬프트로 생성하고, 크레딧은 이미지 생성 기준 한 번만 처리된다. 검증 상태는 `audit.preAnalysis`와 `[generation] pre-analysis` 로그에 남는다. 분석 요청별 사용량과 입출력 메타데이터는 이미지 생성과 같은 서버 AI 호출 장부에 작업 ID로 연결한다. 테스트 `scripts/test-pre-analysis.cjs`.
- 원가 감각: gpt-image-2 high 1회 ≈ 143원, 포즈 생성 1회 매출(20크레딧)은 약 540~710원. `estimated-cost.ts` 단가는 공개 표준 요금 기준 추정치이며 청구서가 아니다. 단가를 바꾸면 날짜와 출처를 주석에 적는다.
- 워커는 `generationId`만 받고, 입력은 `generations` 행에 저장된 값으로만 실행한다.
- 투명 배경 결과도 워커가 받은 PNG를 그대로 `image/png`로 저장하고 확장자는 MIME에서 정한다(`image-format.ts`). 다운로드·갤러리는 PNG 가정이다.
- `gpt-image-2`, `gpt-image-2.6-sunburst`, `gpt-6.1-terra`는 표준 단가로 추정한다. 관리자 화면은 저장된 토큰 수에 최신 `RATE_VERSION`을 적용한다.
- 옛 생성 기록(스타일 ID, background 없음)도 다시 읽혀야 한다.
- 실제 모델 호출 테스트는 비용이 든다 — 실행 전 사용자 확인, 결과는 `docs/rebuild/features/generation/verification/<날짜>-<주제>/`에 보관한다. 생성 품질 코드를 변경하면 [AI 품질 고도화](../../docs/rebuild/ai-refinement.md)와 [생성 검증 기록](../../docs/rebuild/features/generation/README.md)을 함께 갱신한다.

분석 모드와 검색 조건을 바꾸면 `scripts/test-quality-eval-factorial.cjs`를 함께 확인한다. 임대 모드의 제출·저장 경계는 [큐 지침](../jobs/AGENTS.md)을 따른다.
