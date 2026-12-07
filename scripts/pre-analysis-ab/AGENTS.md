[루트 AGENTS.md](../../AGENTS.md)

# scripts/pre-analysis-ab/ — 생성 전 분석 모드 A/B 실험 도구

`PRE_ANALYSIS_MODE`(off·facing·full)를 실제 작업실 캡처로 비교하는 도구다. `npm test`에 포함되지 않는다. 별도의 비과금 RAG 검증은 `node --test scripts/test-visual-rag.cjs`로 실행한다. `VISUAL_RAG_AB_OUTPUT_DIR`를 지정하면 해당 폴더에 `runs.jsonl`을 기록한다. 결과 예시는 `docs/rebuild/features/generation/verification/2026-12-06-pre-analysis-ab/`.

| 파일 | 하는 일 | 주의 |
| --- | --- | --- |
| `scenes.mjs` | 사례별 작업실 장면(PoseState)과 기대 방향 | 사례를 바꾸면 fixture를 다시 캡처 |
| `capture.cjs` | 헤드리스 Chrome으로 작업실을 열고 "이미지 생성"을 눌러 `/api/generate` 요청 본문(PNG·카메라·landmarks)을 `<사례>.png/.json`으로 저장 | 로컬 서버 필요(`TEST_BASE_URL`, 기본 `:1069`). 회원 세션·캐릭터 목록·`/api/generate`는 브라우저 안에서만 가짜로 응답한다(DB·모델 호출 없음). `.env.local`에서 공개 Supabase URL만 읽는다 |
| `run.mjs` | fixture × 모드마다 워커와 같은 경로(`buildPromptFigures` → `runPreAnalysis` → openai 어댑터)로 생성, `runs.jsonl`에 호출별 상태·헤더·지연·토큰·추정 비용 기록 | **유료.** 사용자 승인 후 실행. `--max-images`(기본 30)가 재시도를 포함한 이미지 HTTP 시도 수 상한. 원본 PNG는 `AB_ORIGINALS`(기본 OS 임시 폴더)에 두고 jpg만 결과 폴더에 |
| `audit.mjs` | 유료 실험의 호출 메타데이터를 동일 Supabase AI 장부에 기록 | 0017, 서버 Supabase 자격증명 필요. 실험 결과 파일과 추적 ID로 연결 |
| `report.mjs` | `runs.csv`, `index.html`, `scoring.csv` 템플릿(없을 때만) | — |
| `model-compare.mjs` | A/B 사례 하나(기본 `back_full`)를 `OPENAI_IMAGE_MODEL`로 고른 모델로 한 장 생성. A/B `full` 실행의 검증된 분석을 재사용해 프롬프트를 기준선과 같게 만들고 `<출력>/results.jsonl`에 크기·토큰·원가·지연을 기록 | **유료.** 사용자 승인 후 실행. `--max-images`(기본 4)가 결과 파일 포함 이미지 요청 상한. `--size WxH`는 크기 거부 때 폴백 확인용 |
| `analyze.mjs` | 모드별 지연(평균·p50·p95)·비용·토큰과 평가 파일별 정확도 집계. `--by-case`, `--json`, `--all-runs`, `--scoring a.csv,b.csv` | — |

순서: 서버 띄우기 → `capture.cjs <폴더>/fixtures` → `fixtures/cases.txt` 작성 → `run.mjs <폴더>` → `report.mjs <폴더>` → 사람이 `scoring.csv` 채우기 → `analyze.mjs <폴더>`.
