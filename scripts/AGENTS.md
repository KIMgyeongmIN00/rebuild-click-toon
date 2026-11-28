# scripts/ — 테스트 · 운영 스크립트 · 배포

상위: [../AGENTS.md](../AGENTS.md)

## 테스트 (`test-*.cjs`, `test-*.mjs`)

- 실행: `npm test` (= `node --test --test-concurrency=1 scripts/test-*.cjs scripts/test-*.mjs`). 하나만: `node --test scripts/test-<이름>.cjs`.
- 방식: `typescript.transpileModule`로 `.ts`를 require하는 훅을 걸고 실제 모듈을 불러 단언한다. `@/lib/...` 외부 의존(Supabase, 사용량 기록 등)은 `require.cache`/`Module._resolveFilename`로 스텁.
- 동작을 바꾸면 관련 테스트를 같은 커밋에서 고친다. 새 도메인 규칙에는 테스트를 추가한다.
- 실제 외부 API(OpenAI, PayApp, QStash)를 부르는 테스트를 만들지 않는다.
- `test-review-plan-uses.sql` 등 SQL 검증은 `supabase/bootstrap/*_verify.sql` 방식이 현행.

## 운영 스크립트

| 파일 | 하는 일 | 주의 |
| --- | --- | --- |
| `cloudflare-env-guard.cjs` | 빌드 산출물의 env 정리(sanitize)·배포 전 검사(check) | `cf:build`/`cf:deploy`가 자동 실행 |
| `set-payapp-secrets.sh` | env 파일의 PayApp 값을 Worker secret으로 설정 | **Worker secret 변경 = 사용자 확인 후**. 값 출력 금지 |
| `qstash-schedules.mjs` | QStash 스케줄(reap) 등록 | 외부 변경, 사용자 확인 |
| `seed-demo.mjs` | 시연용 결과 이미지 업로드 | 운영 스토리지 쓰기, 사용자 확인 |
| `evaluate-reference-pose.mjs`, `pose-dataset/` | 사진→포즈 평가·데이터셋 | 유료 API 호출 가능 |
| `compute-ground.ts`, `inspect-rig.ts`, `generate-favicon.mjs`, `browser-launch.cjs` | 개발 도구 | — |

## 배포 (요청받았을 때만)

1. `npm run cf:build` — 로그를 scratchpad 등에 저장하고 **`OpenNext build complete`** 확인.
2. `npm run cf:deploy` — `.open-next`를 재사용하므로 1을 건너뛰면 옛 코드가 나간다.
3. 배포 후 주요 경로(`/`, `/workshop`, `/pricing`, 바뀐 경로) 200 확인. 정적 파일 404는 잠시 캐시일 수 있으니 재확인.
4. 버전 ID를 사용자에게 보고.
