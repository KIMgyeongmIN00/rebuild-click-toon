# 중간 라우터: Next.js App Router와 NestJS

상태: 아키텍처 결정 전 비교. 사용자는 기본 방향으로 Next.js 단일 스택을 제시했다. 기존 서비스는 현재도 Next App Router의 Route Handler를 백엔드 경계로 사용한다.

## 추천 출발점: Next.js 단일 스택

```text
브라우저 → Cloudflare Workers의 Next 화면 / app/api/* Route Handler
          → application service → repository / 외부 서비스
          → Supabase(Auth·DB·Storage), Upstash QStash, AI·결제
```

Route Handler는 HTTP와 입력 검증·인증·출력에 집중하고, 정책·트랜잭션은 프레임워크에 종속되지 않은 서비스/DB RPC로, 외부 접근은 어댑터로 분리한다. 장기 작업은 QStash가 서명된 요청으로 `/api/jobs/run`을 다시 호출해 실행한다(별도 워커 런타임 없음). `proxy.ts`는 공통 요청 처리에 쓰되 API의 인증·인가 대체재로 취급하지 않는다.

제안 폴더(확정 아님): `app/` 화면·라우트, `features/{domain}/` 유스케이스·타입, `server/` 인증·인프라 어댑터, `components/ui/` 디자인 시스템. 서버 전용 코드와 클라이언트 코드를 명확히 분리한다.

## 결정 비교

| 항목 | Next.js Route Handler | 별도 NestJS API |
| --- | --- | --- |
| 구축·운영 | 단일 코드베이스·동일 배포 경계, 초기 단순 | API 서비스·배포·관측·인증 경계 추가 |
| 분리·확장 | 내부 도메인 계층으로 분리, 배포는 웹과 함께 | 여러 클라이언트·별도 배포·팀 경계에 유리 |
| 장기 실행·실시간 | 호스팅 제한 확인, 장기 작업은 QStash 등 큐로 분리 | 별도 서버에서 유연하게 설계 가능하나 호스팅·운영 필수 |
| Cloudflare | 선택한 호환 런타임에서 Route Handler·Node 호환 검증 필요 | Nest를 위한 별도 실행 환경이 필요할 수 있음. CDN만으로 Nest 서버가 생기지 않음 |
| 적합한 시점 | 현재 단일 웹 제품·소규모 팀 | 독립 API/SLA, 모바일·외부 클라이언트, 웹과 다른 확장·소유권이 실제로 필요할 때 |

**결정 보류 조건**: Cloudflare 호환 검증 실패, 별도 실시간 서버 요구, 독립 배포·보안 경계가 확정되면 재평가한다. NestJS를 채택하더라도 Next API는 필요한 BFF로 유지할 수 있으며 통신·쿠키/CORS·인증·관측 비용을 설계해야 한다.

## 라우터 계약 체크리스트

- [ ] API 경로·메서드·request/response 타입과 오류 코드·상태 코드 문서화.
- [ ] 인증 → 리소스별 소유권/역할 검증 → 입력 검증 → 서비스 호출 → 일관된 응답.
- [ ] 결제·웹훅·생성은 멱등 키, 서명 검증, 재시도 및 상태 전이·중복 처리.
- [ ] 이미지 업로드 크기·MIME·접근 권한, 개인 데이터·서명 URL 로그 금지.
- [ ] DB 트랜잭션·RLS·service-role 경계, 환경별 키와 타임아웃·rate limit.
- [ ] 단위·계약·통합 테스트, 실제 호스팅 런타임과 실패 경로 스모크.
- [ ] 향후 Nest 추출 시 도메인 서비스와 어댑터 경계, 버전 관리·세션 전달 방법을 먼저 정한다.

참고: [Next.js Backend for Frontend 공식 안내](https://nextjs.org/docs/app/guides/backend-for-frontend). Route Handler는 공개 HTTP 엔드포인트이며 요청마다 인증·인가를 구현해야 한다.
