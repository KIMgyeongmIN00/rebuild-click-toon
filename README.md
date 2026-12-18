# 클릭툰 (clicktoon)

3D 마네킹으로 포즈를 잡으면, 등록한 캐릭터를 그 포즈로 AI가 그려 주는 웹툰 작가용 서비스.

- 운영: https://app.clicktoon.site (Cloudflare Worker `clicktoon-rebuild`)
- 로컬: `npm run dev` → http://localhost:1059

> 에이전트(Claude, Codex 등)로 작업한다면 [AGENTS.md](./AGENTS.md)에서 시작한다. 루트에는 공통 규칙과 파일 트리만 있고, 폴더마다 `AGENTS.md`가 그 폴더의 규칙을 담는다. 화면 작업은 [DESIGN.md](./DESIGN.md).

## 스택

| 영역 | 사용 |
| --- | --- |
| 웹 | Next.js 16.4.5 App Router(변경판 — `node_modules/next/dist/docs/` 확인), React 19, TypeScript, Tailwind v4 |
| 호스팅 | OpenNext on Cloudflare Workers |
| DB·인증·저장소 | Supabase (Postgres, RLS, Auth) · Cloudflare R2 (이미지) |
| 작업 큐 | Upstash QStash |
| 이미지 생성 | OpenAI [기본 모델](lib/providers/models.ts) `gpt-image-2.6-sunburst` |
| 3D | three, @react-three/fiber, @react-three/drei, MediaPipe(사진 → 포즈) |
| 결제 | PayApp (팝업 결제) |
| 기타 | TanStack Query, zod, sonner, Mixpanel |

## 주요 기능

- **포즈 작업실** `/workshop` — 3D 마네킹(최대 2체)으로 포즈·카메라·조명·캔버스를 잡고, 캐릭터와 그림 스타일을 골라 생성한다. 사진에서 포즈를 가져올 수도 있다.
- **캐릭터** `/characters` — 레퍼런스 이미지와 메타(비율·컨셉 등)를 등록한다.
- **갤러리·피드** `/gallery`, `/feed` — 생성 기록과 공개 자세.
- **요금제** `/pricing` — 결제는 이 화면에서만 시작한다. 팝업이 차단되면 같은 탭에서 결제한다. 복귀 화면은 `/charge/success`이며 서버가 결제 통지로 상태를 확정한다.
- **마이페이지** `/me` — 잔액, 크레딧 내역, 탈퇴.

### 이용 규칙

- **무료 생성 10회** — 1회 쓰면 그 1회가 24시간 뒤 돌아온다.
- **크레딧**(1개월 이용권 Basic·Pro·Studio로 지급) — 포즈 생성 20, AI 컨셉아트 10. 무료 생성이 남아 있으면 그것부터 쓴다.
- 이용권은 결제 즉시 지급되고 자동 갱신은 없다. 기간이 끝나면 남은 크레딧은 사라진다.

## 생성 흐름

```
작업실 → POST /api/generate (검증, 크레딧 차감 RPC)
       → QStash → POST /api/jobs/run (서명 검증)
       → lib/generation: 레퍼런스 다운로드 → 프롬프트 → 이미지 생성 → 결과 저장
       → 실패 처리 후 크레딧 반환 시도 / 멈춘 작업은 /api/jobs/reap이 회수
```

모델에 넣는 이미지 순서: 캐릭터 1..N → 포즈 렌더 → 스타일 예시(선택) → 검색된 구도 참고 이미지(선택).

## 시작하기

### 1. 설치

```bash
npm install
```

### 2. 환경변수 (`.env.local`)

값은 직접 채운다. 키를 채팅·커밋·문서에 붙여 넣지 않는다.

| 이름 | 용도 |
| --- | --- |
| `APP_URL`, `NEXT_PUBLIC_SITE_URL` | 앱 주소 |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase 공개 값 |
| `SUPABASE_SERVICE_ROLE_KEY` | 서버 전용 |
| `OPENAI_API_KEY`, `OPENAI_IMAGE_MODEL`, `OPENAI_POSE_MODEL`, `OPENAI_ANALYSIS_MODEL` | 이미지 생성·사진 자세·장면 분석 |
| `PRE_ANALYSIS_MODE`, `PRE_ANALYSIS_RAG`, `GENERATION_RAG`, `PHOTO_POSE_RAG` | 장면 분석과 참고 예시 검색 설정 |
| `QSTASH_TOKEN`, `QSTASH_CURRENT_SIGNING_KEY`, `QSTASH_NEXT_SIGNING_KEY` (`QSTASH_URL`·`QSTASH_DEV` 선택) | 작업 큐 |
| `PAYAPP_USERID`, `PAYAPP_LINKKEY`, `PAYAPP_LINKVAL`, `PAYAPP_REQUESTKEY`, `PAYAPP_SHOPNAME`, `PAYAPP_OPEN`, `PAYAPP_TESTERS` | 결제 — [docs/rebuild/features/payments/payapp-setup.md](docs/rebuild/features/payments/payapp-setup.md) |
| `NEXT_PUBLIC_MIXPANEL_TOKEN`, `NEXT_PUBLIC_ANALYTICS_*` | 분석(선택) |
| `ADMIN_DEMO_SECRET` | 관리자 시연 모드 |

운영 값은 Worker secret에 있다. 공개 값만 `wrangler.jsonc`의 `vars`에 둔다.

### 3. DB

[마이그레이션 적용 기록과 검증 절차](supabase/bootstrap/AGENTS.md)는 `0021`까지 다룬다. 기존 DB에서는 적용 이력을 먼저 대조한다. R2 이전 후에는 Supabase Storage에 의존하는 과거 검증 SQL을 재실행하지 않는다.

이미지는 [R2 바인딩과 경로 매핑](lib/storage/AGENTS.md)을 사용한다. 로컬 개발 서버의 R2는 처음에 비어 있다.

### 4. 개발

```bash
npm run dev        # localhost:1059에서 계속 실행

# 별도 터미널에서 검사
npx tsc --noEmit   # 타입 검사
npm run lint
npm test           # 브라우저 테스트는 위 개발 서버에 접속한다
```

UI를 바꾸면 PC 폭과 390px 폭에서 모두 확인한다.

## 배포

```bash
npm run cf:build   # 로그에 "OpenNext build complete"가 나와야 한다
npm run cf:deploy  # .open-next를 그대로 올린다 — build를 건너뛰면 옛 코드가 나간다
```

배포 뒤 `/`, `/workshop`, `/pricing`이 200인지 확인한다. 자세한 절차는 [scripts/AGENTS.md](./scripts/AGENTS.md).

## 디렉터리

```
app/          라우트 — (app)/ 서비스 화면, api/ 서버 API
components/   화면 조각 — ui/, pose-editor/, payments/, account/ …
lib/          도메인 로직 — generation/, providers/, jobs/, payments/, pose/ …
types/        저장 데이터 스키마(zod)
supabase/     마이그레이션(bootstrap/), Auth 메일 템플릿
scripts/      테스트, 운영 스크립트, 포즈 데이터셋
public/       정적 파일 — styles/(스타일 예시), models/(3D 모델)
docs/rebuild/ 설계·결정·현황 문서, TODO
```

폴더별 역할과 규칙은 각 폴더의 `AGENTS.md`에 있다. 전체 트리는 [AGENTS.md](./AGENTS.md#파일-트리).

## 문서

- [AGENTS.md](./AGENTS.md) — 공통 규칙과 파일 트리
- [DESIGN.md](./DESIGN.md) — 디자인 방향과 UI 규칙
- [기능별 문서 색인](./docs/rebuild/README.md) — 설계·결정·현황, `todo.md`
