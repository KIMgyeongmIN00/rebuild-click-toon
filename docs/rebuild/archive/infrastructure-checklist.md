# 새 프로젝트 계정·배포 연결 체크리스트

상태: **미실행 계획**, 기준 2026-11-04. 리빌드 프로젝트의 소유·관리 주체는 클릭툰 Google 계정으로 한다. 실제 각 서비스가 Google 로그인을 지원하는지, 계정이 이미 생성됐는지, 조직 초대·역할은 설정되지 않았으므로 확인한다. Mixpanel은 이미 클릭툰 계정 연결이라고 전달받았으므로 신규 계정 설정 범위에서 제외한다. 기존 환경과 섞이지 않게 이벤트 환경 표기만 이후 확인한다.

## 환경과 소유권

| 자원 | 레거시: 계속 유지 | 리빌드: 별도 생성 계획 |
| --- | --- | --- |
| 소스·배포 | 기존 Git/Vercel, 기존 URL, PG 심사 | 별도 저장소 또는 복제본, 별도 Cloudflare Worker·preview·production |
| 도메인 | 기존 Vercel 주소·DNS 보존 | Cloudflare에서 새 도메인 구매 계획. 실제 이름·결제·등록 전 |
| Supabase | 기존 프로젝트·키·Auth·Storage | 클릭툰 계정 소유의 새 조직/프로젝트. dev·staging·prod 분리 범위 결정 |
| 작업 큐 | 기존 Trigger.dev 프로젝트·worker·callback | Upstash QStash(앱 라우트 `/api/jobs/run`·`/api/jobs/reap`). Trigger.dev는 2026-11-23 삭제 |
| Google Analytics | 현재 적용 여부 별도 확인 | 클릭툰 Google 계정의 GA4 속성·웹 스트림 연결 계획 |
| Mixpanel | 기존 클릭툰 계정 설정 유지 | 계정 신규 생성 제외. 같은 프로젝트 사용 시 환경 구분 및 이벤트 중복만 검토 |

새 프로젝트는 레거시의 키를 그대로 복사하거나 같은 결제 콜백을 바라보지 않는다. 별도 Git 저장소를 추천하지만 저장소 이름·권한·생성은 미결정이다. 구매, OAuth 소유권 변경, 프로덕션 설정 및 실데이터 이관은 명시적 실행 계획을 확인한 후 진행한다.

## 1. Supabase 계정·스키마

- [ ] 클릭툰 Google 계정으로 조직 접근·관리자 권한·2단계 인증·복구 관리자 확인. 새 dev/staging/prod 프로젝트와 리전·비용·백업 정책 결정.
- [ ] 데이터 전략 결정: **빈 DB + 테스트 데이터**(초기 권장), 일부 이전, 전체 복제 중 선택. 실제 사용자·결제 데이터는 허가와 검증 없이 복사하지 않는다.
- [ ] [DB 카드](../feature-and-data-cards.md)의 테이블·관계·트리거·RPC·인덱스·RLS·Storage 정책을 요구사항에 맞춰 새 스키마로 설계. 마이그레이션, 정방향·롤백, 테스트와 백업 복구를 검증한다.
- [ ] 새 프로젝트 URL과 공개용 publishable/anon 키를 앱의 공개 설정에, 서버 전용 secret/service-role 키를 비밀 저장소에 등록한다. **서비스 역할 키는 절대 브라우저·Git·문서·로그에 넣지 않는다.** 키의 명칭·호환은 사용할 SDK와 Supabase 설정을 기준으로 확인한다.
- [ ] Auth 사이트 URL, 새/preview 도메인의 정확한 redirect URL, Google OAuth 프로젝트·동의 화면·콜백을 설정한다. 레거시 Google OAuth 설정을 덮어쓰지 않는다.
- [ ] `refs`, `renders`, `results` 등 실제 사용할 private bucket·RLS·서명 URL 유효기간·업로드 제한 설정. DB와 Storage 객체 이관은 별도 작업이다.
- [ ] 관리자·심사 사용자·테스트 무제한 예외를 환경별로 분리. 결제·AI·콜백용 서버 키와 Auth 계정을 로그에 남기지 않는다.
- [ ] 이전이 필요하면 Auth 사용자 ID·비밀번호 해시·OAuth·동의 범위, 세션 재로그인, DB 외래키, Storage 파일, 데이터 정합성·사전 백업·검증 및 철회 절차를 별도 승인한다. 사용자의 계정과 데이터를 무단 복제하지 않는다.

Supabase의 프로젝트 복제는 DB 중심이며 Storage 객체·설정과 Auth 설정·API 키는 자동으로 전부 복제되지 않는다. 제공 방식·플랜·시점별 제약은 [공식 복제 안내](https://supabase.com/docs/guides/platform/clone-project)와 [Auth 이전 안내](https://supabase.com/kb/troubleshooting/migrating-auth-users-between-projects)를 실행 직전에 다시 확인한다.

## 2. Cloudflare: CDN + Next.js 웹/WAS

정적 CDN만으로는 로그인·API·SSR·결제 콜백이 실행되지 않는다. **Cloudflare Workers에서 Next 호환 런타임을 사용해 화면과 App Router API를 함께 실행**하거나, Cloudflare CDN 뒤에 별도 WAS를 두어야 한다. 이 문서는 Workers 경로를 1차 검토 대상으로 한다.

1. [ ] 클릭툰 계정에서 Cloudflare 조직·Workers 권한, 결제 수단·한도·2단계 인증과 백업 관리자 설정.
2. [ ] 새 복제본을 대상으로 호환성 스파이크. Cloudflare는 현재 신규 Next 앱에 **beta인 vinext**를 권장한다. `next/*`, App Router, `proxy.ts`, `after()`, Node crypto/Buffer, Supabase 인증 쿠키, 3D 클라이언트, 이미지·파일 업로드, QStash 서명 검증, 결제 form/콜백을 실제 검증한다. [Cloudflare Next 안내](https://developers.cloudflare.com/workers/framework-guides/web-apps/nextjs/)
3. [ ] vinext의 Next API 재구현과 베타 리스크를 평가하고, 기존 Next 빌드를 적응시키는 [OpenNext](https://developers.cloudflare.com/workers/framework-guides/web-apps/opennext/)도 비교한다. OpenNext의 Node middleware 제한 등 기능별 차이를 확인한다. **어느 쪽도 기존 앱의 호환이 확인된 상태가 아니다.**
4. [ ] 선택한 가이드의 최신 절차로 복제본에 어댑터·Wrangler 설정·`nodejs_compat` 등 필요한 호환 설정을 추가하고, 로컬 preview에서 정적 자산, SSR 및 `/api/*` 라우트를 실행한다. 현재 저장소에는 Cloudflare 빌드/배포 설정이 없으므로 그대로 배포 가능하다고 가정하지 않는다.
5. [ ] 새 Worker의 preview·production을 명시적으로 분리하고 Git 연결·빌드/배포 명령·비밀 변수·롤백을 설정한다. 개발·preview에서 실제 결제 및 운영 데이터를 사용하지 않는다.
6. [ ] 도메인 구매 전 이름·갱신 비용·소유자 확인. 구매 후 새 도메인을 Cloudflare zone/Workers custom domain에 연결하고 DNS·TLS·리디렉션 검증. 기존 Vercel 도메인·DNS는 건드리지 않는다.
7. [ ] 사용자별 페이지, 쿠키·세션, API 응답과 결제 콜백이 CDN에 공유 캐시되지 않는지 확인. 정적 자산만 적절히 캐시하고 invalidation·에러·WAF/rate limit을 검증한다.
8. [ ] 클릭툰 계정으로 접근 권한·백업 관리자·배포 로그와 장애 대응 체계를 문서화한다.

Workers 대시보드 또는 Wrangler에서 민감값을 Secrets로 등록한다. `wrangler secret put`은 새 버전을 **즉시 배포**할 수 있으므로 환경·대상을 확인하고 실제 적용 시 운영 절차를 따른다. [Secrets 공식 안내](https://developers.cloudflare.com/workers/configuration/secrets/)

## 3. 환경 변수 분류 초안

| 이름/종류 | 위치 | 취급 |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` 또는 새 공개 키 | 웹 빌드/클라이언트 | 공개 값. 새 프로젝트 값, 빌드 시 주입 방식·환경별 분리 검증 |
| `SUPABASE_SERVICE_ROLE_KEY` 또는 새 서버 secret | Workers 서버에만 | 비밀·RLS 우회. 브라우저 번들 금지 |
| `QSTASH_TOKEN`, `QSTASH_CURRENT_SIGNING_KEY`, `QSTASH_NEXT_SIGNING_KEY` | Worker 시크릿 | 운영 전용. 로컬은 `QSTASH_DEV=true`로 대신한다 |
| `APP_URL` | 웹/worker | 새 환경의 명시적 origin. 콜백·signed URL·인증 도메인 검증 |
| Google/OpenAI API 키 | 실제 호출하는 작업 런타임 | 서버 전용 비밀, 환경별 권한·한도 |
| `NEXT_PUBLIC_GA_MEASUREMENT_ID` 등 GA ID | 클라이언트 빌드 | 공개 ID, 최종 이름·설치 방식은 구현 시 확정 |
| 이니시스 키·MID | 새 프로젝트가 계약·연동되는 시점 | 공개/비밀 구분, 심사 환경과 분리. 아직 새 프로젝트에 복사하지 않음 |

현재 `next.config.ts`의 Mixpanel 활성화 기본값은 `VERCEL_ENV === production`에 의존한다. Cloudflare에서 동일한 기본값을 가정하면 분석이 꺼질 수 있다. 레거시 설정을 건드리지 않고 새 환경의 공개 빌드 변수와 환경 라벨을 명시적으로 설계·검증한다.

## 4. 작업 큐 (Upstash QStash)

- [x] 생성 작업은 QStash가 서명된 요청으로 `/api/jobs/run`을 호출해 실행한다(`lib/jobs/qstash.ts`). Trigger.dev는 조직 배포가 막혀 2026-11-16 대체했고 2026-11-23 코드·SDK·콜백 라우트를 삭제했다.
- [x] 멈춘 작업 정리는 QStash 스케줄 `reap-stuck-generations`가 10분마다 `/api/jobs/reap`을 호출한다(`scripts/qstash-schedules.mjs`).
- [ ] Worker에 남은 `TRIGGER_SECRET_KEY`·`WORKER_CALLBACK_SECRET` 시크릿을 삭제한다.

## 5. Google Analytics (GA4)

- [ ] 클릭툰 Google 계정으로 GA 계정·GA4 속성과 새 도메인용 웹 데이터 스트림 생성, 관리자·복구 권한과 계정 소유 확인.
- [ ] 측정 ID `G-...`를 해당 스트림에서 확인하고 공개 빌드 설정으로 넣는다. 브라우저 태그나 GTM 중 하나의 설치 방식을 선택하고 중복 삽입하지 않는다. [GA 측정 ID 안내](https://support.google.com/analytics/answer/9539598)
- [ ] 로그인·결제·생성 관련 이벤트 범위, 사용자 식별 정책, Mixpanel과 이벤트/페이지뷰 중복 여부를 설계한다. 이메일·프롬프트·토큰·결제정보 등 민감 데이터는 전송하지 않는다.
- [ ] 동의·개인정보 처리 고지와 저장·보존 정책을 검토하고, 개발/preview 트래픽이 운영 데이터에 섞이지 않게 환경별 스트림·필터 방식을 결정한다.
- [ ] 테스트 기기에서 DebugView/실시간 보고와 SPA 페이지 이동 중복 수집 여부를 확인한다.

## 6. 배포 전 통합 게이트

- [ ] 레거시 Vercel 심사 URL·PG callback·Auth·DB가 변경되지 않았음을 확인한다.
- [ ] 새 도메인 및 인증, 신규 계정 생성, 캐릭터 업로드, AI 작업·실패 복구, 개인 데이터 격리, 분석 이벤트, 로그·비용 제한을 검증한다.
- [ ] 결제는 새 가맹점 계약·도메인 승인·환불 정책·취소 시 횟수 회수 전 실판매하지 않는다.
- [ ] DNS 전환 없이 독립 서비스가 동시에 동작하는지 확인한다. 신규 배포 실패 시 새 Worker만 되돌리는 방법을 시험한다.

## 인증 메일 SMTP (2026-11-27)

- Supabase Auth 메일은 Resend SMTP(`smtp.resend.com:465`, 사용자 `resend`, 비밀번호는 발송 전용 키 `REBUILD_RESEND_API_KEY`)로 보낸다. 보내는 사람 `클릭툰 <noreply@clicktoon.site>`.
- Resend 도메인 `clicktoon.site`(리전 `ap-northeast-1`) 인증 완료. Cloudflare DNS에 `resend._domainkey` TXT, `send` MX·TXT, `rsend` CNAME, `_dmarc` TXT(`p=none`)를 추가했다. 루트 MX·SPF(하이웍스 메일함)는 그대로다.
- 가입 인증 메일 제목은 "[클릭툰] 이메일 인증을 완료해 주세요", 본문은 `supabase/templates/confirm-signup.html`. 템플릿을 바꾸면 Supabase 대시보드(Auth > Emails) 또는 Management API로 다시 넣는다.
- 인증 메일 발송 한도는 시간당 30통(Resend 무료 플랜 하루 100통 안쪽). 가입이 늘면 Resend 요금제와 함께 올린다.
- 설정용 키: `REBUILD_RESEND_ADMIN_API_KEY`(Full access, 도메인 관리용 — 작업 후 폐기 가능), `REBUILD_SUPABASE_ACCESS_TOKEN`(Supabase 개인 액세스 토큰).
