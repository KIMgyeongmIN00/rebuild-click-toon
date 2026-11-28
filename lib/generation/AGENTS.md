# lib/generation/ — AI 생성 파이프라인

상위: [../AGENTS.md](../AGENTS.md) · 루트: [../../AGENTS.md](../../AGENTS.md)

이 문서는 `lib/generation/`, `lib/providers/`, `lib/jobs/`, `lib/credits/cost.ts`를 함께 다룬다.

## 흐름

1. 화면 → `/api/generate`(포즈) 또는 `/api/characters/from-concept`(컨셉아트).
2. 라우트가 `enqueue_metered_generation` RPC 호출. 동시 생성 1건, 시간당 한도, 무료 생성/크레딧 차감을 **DB가 한 번에** 판단하고 `generations` 행과 outbox를 만든다.
3. QStash(`jobs/qstash.ts`)가 `/api/jobs/run`을 서명된 요청으로 호출. 재시도 1회, 시도당 15분.
4. `run.ts`의 `runGeneration`: 레퍼런스 다운로드 → `providers/prompt.ts`의 `buildPrompt` → 어댑터(`providers/openai.ts` gpt-image-2 `images.edit`, `providers/google.ts`).
5. 결과를 `results` 버킷에 저장, `finalize.ts`가 상태 전이(멱등 — 비종료 상태에서만 진행). 실패하면 `credit_refund`로 자동 반환.
6. `/api/jobs/reap`이 멈춘 작업을 실패 처리.
7. 품질 재시도: `enqueue_quality_retry`. 한도는 `docs/rebuild/generation-limits.md`.

## 이미지 순서 = 프롬프트 번호

어댑터에 넘기는 배열 순서가 프롬프트의 `[IMAGE n]`이다.
**캐릭터들(1..N) → 포즈 렌더(N+1) → 스타일 예시 그림(N+2, 있을 때만).**
순서를 바꾸면 `prompt.ts`, 두 어댑터, `providers/types.ts`, 관련 테스트를 함께 바꾼다.

## 파일

| 파일 | 하는 일 |
| --- | --- |
| `run.ts` | 생성 실행 본체, `loadStyleImage`(`public/styles/ref`를 APP_URL로 10초 제한 fetch, 실패해도 진행) |
| `finalize.ts` | 상태 전이와 크레딧 확정/환불 |
| `characters.ts`, `figures.ts` | 장면에서 캐릭터 순서·피규어 정보 추출 |
| `usage.ts`, `estimated-cost.ts`, `provider-audit.ts` | 모델이 보고한 토큰·추정 원가·감사 기록 |
| `image-format.ts` | 응답 MIME으로 확장자 결정 |
| `providers/prompt.ts` | 프롬프트 조립: 정체성 유지, 스타일 지시, STYLE REFERENCE 블록, 조명, 배경(auto/white) |
| `providers/figure-layout.ts` | 화면 좌표 → 위치 서술 |
| `providers/retry.ts` | 429·5xx 재시도 |
| `jobs/qstash.ts`, `jobs/queue.ts`, `jobs/demo.ts` | 큐, 서명 검증, 시연 모드 결과 복사 |
| `credits/cost.ts` | 1건당 실비용 추정 |

## 규칙

- 원가 기준: gpt-image-2 high 1회 ≈ 143원. 모델·품질 옵션을 바꾸면 원가와 크레딧 가격(`lib/payments/AGENTS.md`)의 마진을 다시 계산해 사용자에게 보고한다.
- 생성 입력은 모두 `generations` 행에 저장된 값으로만 실행한다(워커는 `generationId`만 받는다).
- 예시 그림의 인물을 따라 그리지 않게 하는 문구, 캐릭터 정체성 유지 문구는 품질에 직접 영향 — 바꾸면 샘플 생성으로 확인하고 결과를 `docs/rebuild/ai-test-results/<날짜>-<주제>/`에 저장한다. 유료 호출이므로 실행 전 사용자 확인.
- 실제 API 키로 하는 생성 테스트는 비용이 든다. 단위 테스트는 어댑터를 스텁한다.

## 같이 바꿀 것

- 프롬프트·스타일: `lib/pose/paint-styles.ts`, `scripts/test-workshop-tabs.cjs`.
- 큐 설정: `scripts/qstash-schedules.mjs`, `scripts/test-qstash-jobs.cjs`.
- 상태·차감 규칙: `supabase/AGENTS.md`(새 마이그레이션), `generation-limits.md`.
