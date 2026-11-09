# Cloudflare 리빌드 배포 상태

- `clicktoon.site`는 Cloudflare DNS를 사용하며 하이웍스 MX·SPF를 유지한다.
- 리빌드 전용 Worker `clicktoon-rebuild`가 `https://app.clicktoon.site`에 연결되어 있다. `workers.dev`는 비활성화했으며 레거시 배포와 분리되어 있다.
- 신규 Supabase 키, 운영 AI 키, Trigger 운영 키 및 콜백 비밀값을 Worker에 설정했다. 키 값은 저장소에 기록하지 않는다.
- Trigger 리빌드 프로젝트 `proj_goooxoptpswxnywnamcl`의 운영 환경 변수는 설정했다. 작업 배포는 `Deployments are not available for this organization` 응답으로 실패했으며 해결 전 AI 생성은 정상 동작을 보장할 수 없다.
- 홈페이지·로그인·작업실·환불 정책 HTTP 200, 신규 GLB 200, 개발 전용 리그 API 404를 확인했다. 실제 로그인, Supabase Auth 리디렉션, AI 생성 및 콜백은 추가 검증이 필요하다.
- OpenNext의 Next.js Node proxy 지원은 실험적이므로 실제 인증 갱신과 API 동작을 검증해야 한다.
- 모델 원본 압축파일은 `.assetsignore`로 배포에서 제외한다. GLB는 사용한다.
- 운영 빌드 시 `NEXT_PUBLIC_*` 값을 리빌드 운영 설정으로 명시한다. `.env.local` 개발 키나 개발용 분석 설정을 운영에 그대로 사용하지 않는다.
