# lib/ — 도메인 로직과 외부 연동

상위: [../AGENTS.md](../AGENTS.md)

React에 묶이지 않은 계산·연동 코드. 서버 전용 파일은 맨 위 주석에 `Server only`라고 쓰고, 클라이언트 컴포넌트에서 import하지 않는다.

## 다음 판단

| 요청 | 읽을 문서 |
| --- | --- |
| AI 생성 실행·프롬프트·모델 어댑터·작업 큐·원가 | [generation/AGENTS.md](./generation/AGENTS.md) (`providers/`, `jobs/`, `credits/cost.ts` 포함) |
| 결제·요금제·크레딧·무료 생성·환불 | [payments/AGENTS.md](./payments/AGENTS.md) (`quota.ts` 포함) |
| 리그·포즈 계산·사진→포즈·그림 스타일·저장 자세 | [pose/AGENTS.md](./pose/AGENTS.md) |
| 약관·사업자 정보·동의 | [legal/AGENTS.md](./legal/AGENTS.md) |
| 그 밖 | 아래 표 |

## 작은 폴더 (별도 문서 없음)

| 경로 | 하는 일 | 규칙 |
| --- | --- | --- |
| `supabase/` | `server.ts`(service role 클라이언트, 버킷 상수 `refs`·`results`, `signedUrl`), `browser.ts`, `session.ts`(`getSessionUser`) | service role은 서버에서만. 브라우저 클라이언트로 쓰기 금지 |
| `auth/admin.ts` | `isAdmin` | 역할 이름은 `clicktoon_admin` 하나 |
| `data/queries.ts` | TanStack Query 키·fetch, 원장 항목 타입 | 페이지 간 공유 데이터는 여기 키를 재사용 |
| `ui/` | `friendly-error`(에러 코드 → 문구), 다이얼로그 포커스, 실행 취소, `use-hydrated` | 새 서버 에러 코드는 여기에 문구 추가 |
| `local/` | 비로그인 캐릭터(IndexedDB), 생성 대기 스냅샷, 로그인 후 동기화 | 로그인 흐름 바꿀 때 확인 |
| `feed/types.ts`, `server/feed.ts`, `server/saved-poses.ts` | 공개 피드 항목·생성 설정 읽기, 자세 저장 입력 검증 | 옛 기록의 빠진 값은 null로 |
| `home/`, `characters/examples.ts` | 홈 예시 피드, 시작용 예시 캐릭터(`public/examples`) | 운영자가 고른 예시 |
| `analytics/` | Mixpanel 이벤트(브라우저·서버), 동의 | 국외 접속은 동의 후. IP·화면 녹화 수집 안 함. 쿠키 정책 표와 일치 |
| `seo/site.ts` | 사이트 이름·설명·URL | 메타데이터 단일 출처 |
| `storage/presign.ts`, `image/thumbnail.ts` | 업로드 URL, 썸네일 | — |
| `demo*.ts` | 시연 모드(서명 쿠키, 실제 AI 호출 없음) | 클라이언트 값은 배지 표시용, 판정은 서버 쿠키 |
| `distortion.ts` | 캡처 이미지 렌즈 왜곡 | — |
| `utils.ts` | `cn()` | — |
