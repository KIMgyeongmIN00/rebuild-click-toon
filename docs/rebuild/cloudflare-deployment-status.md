# Cloudflare 리빌드 배포 상태

- `clicktoon.site`는 Cloudflare DNS를 사용하며 하이웍스 MX·SPF를 유지한다.
- 리빌드 전용 Worker `clicktoon-rebuild`가 `https://app.clicktoon.site`에 연결되어 있다. `workers.dev`는 비활성화했으며 레거시 배포와 분리되어 있다.
- 신규 Supabase 키와 운영 AI 키를 Worker에 설정했다. 키 값은 저장소에 기록하지 않는다.
- Trigger 리빌드 프로젝트 `proj_goooxoptpswxnywnamcl`은 작업 배포가 `Deployments are not available for this organization`으로 막혀 있다(Trigger.dev 문의 결과 보안상 불가). 그래서 2026-11-16에 생성 작업 큐를 **Upstash QStash**로 전환했다(`lib/jobs/qstash.ts`, `app/api/jobs/run/route.ts`).
- QStash 운영 값 `QSTASH_URL`(us-east-1), `QSTASH_TOKEN`, `QSTASH_CURRENT_SIGNING_KEY`, `QSTASH_NEXT_SIGNING_KEY`를 Worker 시크릿으로 설정했다. 2026-11-23 Trigger.dev 코드·SDK·콜백 라우트를 모두 삭제했고 생성은 QStash로만 돈다. Worker에 남은 `TRIGGER_SECRET_KEY`·`WORKER_CALLBACK_SECRET`은 이 버전 배포 후 삭제한다. 리빌드 Trigger 프로젝트의 dev·prod 큐는 비어 있음을 확인했다.
- 2026-11-24 현재 운영 버전 `0b58e7fd-d3f2-4ef4-aeb6-b67a40c32666`(`main` 커밋 `b00beb4`: 마이페이지 사이드 탭과 사용 내역, 11월 QA 반영(사진 팝업 1-1, 인물 카드, 툴바 툴팁, 예시 캐릭터, 스타일 견본), 임시 이메일 가입 `/signup`, 자세 계정 저장(썸네일·모음·공개 범위 3단계)과 브라우저 저장 이전, 홈 기획안 배치(실시간 인기 포즈 패널, "다른 사람들의 결과물" 피드, 운영 예시 그림 17장), DB 마이그레이션 0015 적용). 되돌릴 때는 직전 버전 `c16e0482-3141-4690-ba41-71489770a4b0`로 `npx wrangler rollback`한다. 배포 후 `/`·`/workshop`·`/signup`·`/login`·`/pricing`·약관·사진 안내·예시 이미지·GLB 200, `/api/feed`·`/api/compositions/popular`·`/api/compositions/counts` 응답, 비로그인 `/api/saved-poses`·`/api/collections` 401, 서명 없는 `/api/jobs/run` 401을 확인했다. 배포 토큰에는 접속 IP 제한이 있어 다른 네트워크에서는 토큰에 IP를 추가해야 한다.
- 2026-11-23 운영 버전 `c16e0482-3141-4690-ba41-71489770a4b0`(`main` 커밋 `f984e3d`: 원본 그림체, 생성·분석 대기 화면과 클릭 러너 미니게임, 사진 미리보기 후 분석, 배지 인물 선택·발밑 이동 핸들, 생성 상태 전역 관리와 TanStack Query 캐시, Trigger.dev 삭제(QStash 전용), 2인 색 구분 렌더·앞뒤 깊이 추정). 되돌릴 때는 직전 버전 `57995440-e443-4f05-a915-2b3bfe327dd1`로 `npx wrangler rollback`한다. 배포 후 `/`·`/workshop`·`/login`·`/characters`·환불 정책·GLB 200, 서명 없는 `/api/jobs/run`·`/api/jobs/reap` 401, 삭제한 콜백 라우트 404, `poseDebug` 404, 빌드 산출물에 `QSTASH_DEV` 없음을 확인했다.
- 2026-11-22 운영 버전 `57995440-e443-4f05-a915-2b3bfe327dd1`(`main` 커밋 `28d72cf`: 공개 홈 `/`, 작업실 `/workshop` 이동과 3탭 개편, 그림 스타일 6종, 브라우저 자세 저장, 사진 2인 인식·캐릭터 배정, 되돌리기, 사진 업로드 팝업). 되돌릴 때는 직전 버전 `df29ee77-c030-4627-b2ee-062dfc800f84`로 `npx wrangler rollback`한다. 배포 후 `/`·`/workshop`·`/login`·`/characters`·환불 정책·GLB 200, 서명 없는 `/api/jobs/run` 401, `poseDebug` 404를 확인했다.
- 2026-11-16 운영 버전 `df29ee77-c030-4627-b2ee-062dfc800f84`(`main` 커밋 `7cfbd84`: QStash, OpenAI 전용 생성, 이미지→포즈 베타, 사용자용 오류 문구, 픽셀아트 커서 파비콘). 직전 버전은 `e362c7fc-8625-45ae-b967-caf893eecfc6`(커밋 `07720bf`), 그 전은 `01a9b175-b6e9-4703-97d9-c0e976b92e22`(커밋 `78cc58f`)와 `4ef7f258-bc32-40a8-b630-7fb61b281412`이며 `npx wrangler rollback <버전>`으로 되돌릴 수 있다.
- **계정이 Workers 무료 플랜이라 요청당 CPU가 10ms로 제한된다.** 운영에서 `/api/generate`가 CPU 128ms 시점에 `exceededCpu`(503)로 끊긴 것을 확인했다. 유료 플랜(요청당 CPU 기본 30초) 전환 전에는 이미지 생성과 이미지→포즈 분석이 실패할 수 있다. 전환 후 생성 1건으로 CPU·메모리(128MB)를 확인한다.
- 정리 작업은 QStash 스케줄 `reap-stuck-generations`(`*/10 * * * *` → `POST /api/jobs/reap`)가 호출한다. 등록·갱신은 `scripts/qstash-schedules.mjs`.
- 배포 후 `/`, `/login`, GLB 200, 서명 없는·위조된 `/api/jobs/run` 401, 개발 전용 라우트 404를 확인했다. **운영에서의 실제 이미지 생성 1건(Worker 안 실행의 CPU·메모리 한도 포함)은 아직 검증하지 않았다.**
- 운영 빌드는 `wrangler.jsonc`의 `vars` 값을 `NEXT_PUBLIC_ANALYTICS_*`, `NEXT_PUBLIC_MIXPANEL_*`, `APP_URL` 환경 변수로 넘겨 실행했다. `.env.local`은 분석이 꺼진 로컬 값이라 그대로 빌드하면 운영 분석이 꺼진다.
- 홈페이지·로그인·작업실·환불 정책 HTTP 200, 신규 GLB 200, 개발 전용 리그 API 404를 확인했다. 실제 로그인, Supabase Auth 리디렉션, AI 생성 및 콜백은 추가 검증이 필요하다.
- OpenNext의 Next.js Node proxy 지원은 실험적이므로 실제 인증 갱신과 API 동작을 검증해야 한다.
- 모델 원본 압축파일은 `.assetsignore`로 배포에서 제외한다. GLB는 사용한다.
- 운영 빌드 시 `NEXT_PUBLIC_*` 값을 리빌드 운영 설정으로 명시한다. `.env.local` 개발 키나 개발용 분석 설정을 운영에 그대로 사용하지 않는다.
