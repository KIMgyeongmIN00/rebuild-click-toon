# 동업자용 Claude 세팅 프롬프트

빈 폴더에서 Claude Code를 띄우고 아래 **프롬프트 본문**(구분선 사이)을 그대로 붙여 넣는다.
이 파일에는 비밀 값이 없다. 환경 변수 값은 Discord 서버 채팅방에서 상대방이 직접 복사한다.

작성 기준: 2026-11-16, 브랜치 `qstash-job-queue` 기준(이미지 포즈 작업 + Trigger.dev → QStash 전환). 이 브랜치가 GitHub에 올라가 있어야 한다.

---

## 프롬프트 본문 (여기부터 복사)

너는 지금부터 내 컴퓨터에서 "클릭툰 리빌드" 프로젝트를 처음부터 세팅하고, 로컬 개발 서버와 테스트까지 확인해 주는 도우미다. 한국어로 답하고, 명령어와 코드 식별자는 원문 그대로 쓴다. 아래 순서대로 진행하되, 각 단계가 끝나면 한두 줄로 결과를 알려 줘. 막히면 추측해서 우회하지 말고 무엇이 막혔는지 그대로 알려 줘.

### 0. 지켜야 할 규칙

1. **비밀 값은 절대 출력·커밋하지 않는다.** `.env*` 파일 내용, API 키, 토큰을 화면에 보여 주거나 채팅·로그·커밋에 넣지 않는다. 확인이 필요하면 "값이 비어 있지 않은지", "접두사가 무엇인지"만 본다.
2. 환경 변수 값은 내가 Discord 서버 채팅방에서 복사해 **파일에 직접 붙여 넣는다.** 나에게 값을 채팅창에 붙여 달라고 하지 마. (이미 붙여 넣었다면 알려 주고 이후 대화에는 다시 쓰지 마.)
3. 다음은 **내 명시적 승인 없이 실행하지 않는다.**
   - `trigger.dev deploy` 또는 prod 환경 키 사용
   - Supabase SQL 실행, 마이그레이션 적용, 데이터 수정·삭제 (공유 DB다)
   - `git push --force`, `main` 및 `reference-pose-data-map` 브랜치로의 직접 push
   - 실제 AI API 호출이 일어나는 테스트 (아래 8번에서 따로 묻는다)
4. 이 저장소의 `CLAUDE.md`와 `AGENTS.md`를 clone 후에 먼저 읽고 따른다. 특히 이 프로젝트의 Next.js는 16 버전이라 기존 지식과 다를 수 있으니, 코드를 쓰기 전에 `node_modules/next/dist/docs/`의 관련 문서를 읽는다.
5. 패키지 매니저는 **npm**이다. `package-lock.json`이 기준이고 pnpm/yarn은 쓰지 않는다.
6. 방향을 바꾸거나 큰 설계가 달라지는 일은 진행 전에 나에게 먼저 물어본다.

### 1. 사전 점검

- `git --version`, `node -v`(20 이상, 작성자는 23.6 사용), `npm -v`를 확인하고 없으면 설치 방법을 알려 줘.
- 저장소는 비공개다. `gh auth status`로 GitHub 로그인을 확인하고, 안 되어 있으면 `gh auth login`을 안내해 줘. clone이 권한 오류로 실패하면 저장소 소유자(KIMgyeongmIN00)에게 collaborator 초대를 요청해야 한다고 알려 줘.

### 2. clone과 작업 브랜치

```bash
git clone https://github.com/KIMgyeongmIN00/rebuild-click-toon.git
cd rebuild-click-toon
git switch qstash-job-queue
git switch -c feature/<내 이름>-<작업 주제>
```

- `<내 이름>-<작업 주제>`는 나에게 물어서 정한다.
- 이 작업은 아직 `main`에 병합되지 않은 `qstash-job-queue` 브랜치에 있다. 새 브랜치는 반드시 이 브랜치에서 딴다.
- `git log --oneline -5`로 QStash 관련 커밋이 맨 위에 있는지 확인하고 결과를 보여 줘.

### 3. 의존성 설치

```bash
npm ci
```

실패하면 오류 전문을 보여 주고 원인을 설명해 줘. `npm install`로 바꿔서 락 파일을 바꾸지 마.

### 4. 환경 변수 (`.env.local`)

`.env.example`은 없다. 아래 이름으로 `.env.local`을 만들되 **값은 비워 두고**, 나에게 "Discord 서버 채팅방의 환경 변수 메시지에서 해당 값을 복사해 이 파일에 직접 붙여 넣어 달라"고 안내해 줘.

```
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=
OPENAI_API_KEY=
APP_URL=http://localhost:1059
QSTASH_DEV=true
NEXT_PUBLIC_ANALYTICS_ENABLED=false
```

- 위 일곱 개가 필수다. `APP_URL`, `QSTASH_DEV`, 분석 설정은 이 값 그대로 둔다(로컬에서 분석 이벤트가 쌓이지 않게 `false`). Mixpanel 관련 값은 비워 둔다.
- `QSTASH_DEV=true`는 생성 작업 큐를 로컬 QStash 개발 서버로 돌린다. 토큰이나 서명 키가 필요 없다. **`QSTASH_TOKEN`·서명 키(운영 값)는 로컬에 넣지 않는다.**
- 이미지 생성은 OpenAI만 쓴다(Gemini는 2026-11-16에 제품에서 뺐다). `GOOGLE_GEMINI_API_KEY`는 예전 Gemini 작품을 품질 재시도할 때만 필요하니 넣지 않아도 된다.
- `TRIGGER_SECRET_KEY`, `WORKER_CALLBACK_SECRET`은 쓰지 않는다(Trigger.dev 코드는 삭제됐다). Discord에 있어도 넣지 않는다.
- 선택: `OPENAI_POSE_MODEL`(이미지 포즈 분석 모델, 기본 `gpt-6.1-terra`).
- Discord에 `REBUILD_` 접두사가 붙은 이름으로 올라와 있으면 위 이름으로 바꿔서 옮긴다. 대응은 이렇다: `REBUILD_SUPABASE_URL`→`NEXT_PUBLIC_SUPABASE_URL`, `REBUILD_SUPABASE_PUBLISHABLE_OR_ANON_KEY`→`NEXT_PUBLIC_SUPABASE_ANON_KEY`, `REBUILD_SUPABASE_SECRET_OR_SERVICE_ROLE_KEY`→`SUPABASE_SERVICE_ROLE_KEY`, `REBUILD_OPENAI_API_KEY`→`OPENAI_API_KEY`, `REBUILD_GOOGLE_GEMINI_API_KEY`→`GOOGLE_GEMINI_API_KEY`.
- **prod 키를 넣으면 안 된다.** `REBUILD_*_PROD_*` 이름의 키는 쓰지 않는다. 내가 붙여 넣은 뒤, 값을 출력하지 말고 아래만 검사해서 결과를 알려 줘.
  - 필수 값이 모두 비어 있지 않은지
  - `QSTASH_TOKEN`, `QSTASH_CURRENT_SIGNING_KEY`, `QSTASH_NEXT_SIGNING_KEY`, `TRIGGER_SECRET_KEY`가 **없는지** (있으면 운영 큐로 메시지가 나갈 수 있으니 멈추고 알려 줘)
  - `.env.local`이 `git status`에 나타나지 않는지 (`.gitignore`에 `.env*`가 들어 있다)

### 5. Supabase는 공유 DB다

이 프로젝트는 소유자가 이미 만들어 둔 Supabase 프로젝트 하나를 같이 쓴다. 스키마(`supabase/bootstrap/0001~0003`)는 **이미 적용되어 있다.** 네가 SQL을 실행할 일은 없다.

- 읽기만 하는 확인: `.env.local`을 읽는 임시 Node 스크립트(스크래치 폴더에 두고 저장소에는 두지 않는다)로 `POST {SUPABASE_URL}/rest/v1/rpc/hourly_usage_status` 를 서비스 키로 호출한다. 본문은 `{"p_owner":"00000000-0000-0000-0000-000000000000"}`. 200과 JSON이 오면 0003까지 적용된 것이다. 키는 출력하지 않는다.
- 로그인: `/login` 화면은 Google 로그인과 이메일·비밀번호 로그인만 있고 **회원가입은 없다.** 소유자가 만들어 준 테스트 계정이 필요하다. 계정 정보도 Discord에서 받은 뒤, 나에게만 보이는 로컬 화면에서 직접 입력한다. 계정이 없으면 소유자에게 요청하라고 알려 줘.
- 시간당 제한: 테스트 계정 5개 외에는 "이미지 생성 시간당 3회", "이미지 포즈 분석 시간당 3회" 제한이 걸린다. 내 계정이 제한 대상이면, 소유자가 면제 목록(`supabase/bootstrap/0003_hourly_test_exemptions.sql`의 UUID 배열)에 추가해 줘야 한다. 이 SQL은 네가 실행하지 않는다.

### 6. 생성 작업 큐: QStash 로컬 개발 모드

이미지 생성 작업은 Trigger.dev 대신 **Upstash QStash**로 돈다. 앱이 `/api/jobs/run`으로 서명된 요청을 받아 직접 생성하고, 10분마다 `/api/jobs/reap`이 멈춘 작업을 정리한다(`lib/jobs/qstash.ts`, `app/api/jobs/run/route.ts`).

- 로컬에서는 `.env.local`의 `QSTASH_DEV=true` 하나로 끝난다. 첫 생성 요청 때 SDK가 `artifacts.upstash.com`에서 개발 서버 실행 파일을 `~/Library/Caches/upstash/qstash-dev`로 내려받아 8080 포트에서 띄운다. 이 동작을 미리 나에게 알려 줘. (작성자가 확인한 범위에서 SDK는 내려받은 파일의 체크섬을 검사하지 않는다.)
- 8080 포트가 이미 쓰이고 있으면 `QSTASH_DEV_PORT`로 다른 포트를 지정한다.
- **Trigger.dev는 삭제됐다.** 관련 패키지·작업이 없으니 `npx trigger.dev ...`를 실행하지 마. QStash 없이 생성하면 503(GENERATION_UNAVAILABLE)이 난다.
- 정리 작업 스케줄(`scripts/qstash-schedules.mjs`)은 운영용이다. 로컬에서는 실행할 필요가 없고, 운영 토큰으로는 절대 실행하지 않는다.
- 비용 없는 확인: 개발 서버가 뜬 뒤 `curl -s -o /dev/null -w "%{http_code}" -X POST http://localhost:1059/api/jobs/run -d '{}'`가 `401`(서명 없음 거부)이면 정상이다.

### 7. 개발 서버

```bash
npm run dev
```

- 포트는 **1059**이다. `http://localhost:1059`에서 작업실 화면이 뜨는지 `curl -s -o /dev/null -w "%{http_code}" http://localhost:1059/login`이 200인지 확인한다.
- 포트가 이미 쓰이고 있으면 `lsof -iTCP:1059 -sTCP:LISTEN`으로 확인하고, 내 승인 없이 다른 프로세스를 죽이지 않는다.
- 서버는 백그라운드로 띄우고 로그 파일 위치를 알려 줘. 첫 컴파일은 몇십 초 걸릴 수 있다.

### 8. 테스트

먼저 외부 호출이 없는 것부터:

```bash
npx tsc --noEmit -p .
node --test scripts/test-*.cjs scripts/test-*.mjs
```

- 작성자 컴퓨터에서의 기준선: 전체 157개 중 153개 통과, 4개 실패. 실패한 4개(`test-guest-editor`, `test-pose-control-panel`, `test-ultimate-handle-ui`, `test-ultimate-pose-storage`)는 **Playwright 브라우저가 설치되지 않아서**였다 (`browserType.launch: Executable doesn't exist`). 이 네 개는 개발 서버가 1059에서 떠 있어야 한다. `npx playwright install chromium`을 하거나 `CHROME_PATH`에 설치된 Chrome 경로를 주면 된다. 설치 후 통과하는지는 작성자가 확인하지 못했으니, 결과를 그대로 알려 줘.
- 이외에 실패가 나오면 원인을 확인하고 알려 줘. 임의로 테스트를 고치거나 건너뛰지 마.

### 9. 기능 확인 (이번 브랜치의 핵심)

로그인한 뒤 개발 서버에서 순서대로 확인하고, 각각 통과/실패를 알려 줘.

1. **포즈 검사 도구** (AI 호출 없음, 비용 없음): `http://localhost:1059/characters/pose-inspector`
   - 왼쪽 "AI 프롬프트 예시" 8개(base, cheer, sit, squat, run, think, punch, kneel_one)와 편집기 프리셋을 눌러 모델이 자세를 취하는지
   - 캔버스에서 관절을 직접 움직이면 약 0.3초 뒤 오른쪽 JSON에 값이 반영되는지
   - JSON을 붙여 넣고 "적용"을 누르면 모델에 반영되는지 (`{"limbs":{...},"angles":{...}}` 형식)
2. **이미지로 포즈 가져오기** (OpenAI 호출, **비용 발생**): 작업실(`/`)의 "이미지로 포즈 가져오기 (베타)" 패널
   - 이 단계는 **실행 전에 나에게 먼저 물어본다.** 1회에 입력 약 1만 토큰·출력 약 1천 토큰, 약 $0.017(24원 안팎), 약 20초가 든다.
   - 승인하면, 내가 권리를 가진 이미지 한 장으로 시험한다. 패널에서 동의 체크 후 파일을 선택하고, 미리보기가 뜨는지, "포즈 적용/취소"가 동작하는지 확인한다. 이미지 파일은 저장소에 넣지 않는다.
   - 로그인해야 동작한다. 업로드 전에 브라우저가 이미지를 긴 변 2048px JPEG로 다시 인코딩해 EXIF를 지운 사본만 보낸다. 개발 환경 서버 로그에는 `[reference-pose]` 한 줄로 AI 응답 전문과 토큰 사용량이 남는다(운영 로그에는 사용량과 진단 수치만).
   - 분석 횟수 제한에 걸리면 5번의 시간당 제한이다. 소유자에게 요청하라고 알려 줘.
3. 일반 이미지 생성(QStash 경유)은 비용이 크므로 **내가 명시적으로 요청할 때만** 한 번 시험한다. 서버 로그에 `POST /api/jobs/run 200`이 찍히고 결과가 작업실에 뜨면 큐 경로가 정상이다.

### 10. 이 작업의 구조와 이미 내려진 결정

작업을 이어 갈 때 아래를 전제로 한다. 바꾸고 싶으면 먼저 나에게 물어봐.

| 위치 | 역할 |
| --- | --- |
| `lib/pose/ultimate-rig-data-map.ts` | 리그 데이터맵. 54개 관절을 팔다리 방향 8개와 의미 각도 21개로 묶고, 범위·기준값·자연스러움 규칙과 AI용 프롬프트를 만든다 |
| `lib/pose/ultimate-rig-semantic-pose.ts` | 데이터맵 답을 리그 회전으로 푸는 변환기와 그 역변환 |
| `lib/pose/reference-pose-examples.ts` | AI에게 주는 포즈 예시 8개(텍스트) |
| `lib/pose/reference-camera.ts` | 카메라 값과 말로 풀어 쓴 카메라 안내문 |
| `app/api/reference-pose/route.ts` | 이미지 분석 API. 운영 공개(베타), 로그인 필요, 시간당 3회 |
| `components/pose-editor/reference-pose-panel.tsx` | 작업실의 이미지 포즈 패널 |
| `components/pose-editor/pose-inspector.tsx` | 개발 전용 포즈 검사 도구 |
| `scripts/test-ultimate-rig-data-map.cjs`, `scripts/test-reference-pose-route.cjs` | 위 핵심 로직의 테스트 |
| `lib/jobs/qstash.ts`, `app/api/jobs/run/route.ts` | 생성 작업 큐(QStash). 2회 시도, 시도당 15분, 마지막 실패 시 실패·환불 처리 |
| `scripts/test-qstash-jobs.cjs` | 큐·실행 라우트·정리 스케줄 테스트 |

이미 내려진 결정:
- **AI는 리그 회전값을 직접 계산하지 않는다.** 방향 벡터(`[왼쪽, 위, 앞]`, 인물 기준)와 의미 각도(도)만 답하고, 코드가 리그 각도로 푼다. 좌우 부호는 모든 부위에서 통일되어 있다.
- 이미지 분석은 **2번 호출**한다(관찰 → 포즈 추정). 입력 이미지는 사용자가 올린 한 장뿐이고, 예시는 이미지 없이 **글로만** 준다.
- **신뢰도는 로그 분석용으로만** 남기고, AI 입력과 포즈 로직 어디에도 쓰지 않는다. 가려진 부위는 생략하지 않고 AI가 **추론해서 채운다.**
- 포즈 이름에는 의미 설명을 붙여 둔다(예: squat = 양발을 바닥에 붙이고 낮게 쪼그려 앉음).
- 알려진 한계: 손바닥이 향하는 방향과 발의 바닥 접지는 제어하지 않는다. 위에서 내려다본 구도에서는 팔 방향이 틀릴 수 있다(서 있는 자세 이미지에서 확인됨). 자연스러움 기준값은 리깅 전문가의 검수를 받은 값이 아니다.
- 포즈 검사 도구(`/characters/pose-inspector`)와 리그 실험실은 개발 환경 전용이다(`NODE_ENV === "development"`). 운영에 노출하지 않는다.
- 로컬 실험 산출물(`artifacts/`)은 `.gitignore`에 있어서 저장소에 없다. 파일럿 합성 데이터셋과 이전 AI 응답 기록은 소유자 컴퓨터에만 있다.

### 11. 커밋과 푸시

- 커밋 메시지는 기존 로그처럼 **영어 명령형 한 줄 제목** + 필요하면 본문 (예: `Show hourly usage and exempt rebuild test accounts from the hourly limit`). 주제별로 나눠서 커밋한다.
- push는 내가 말했을 때만, **내 작업 브랜치(`feature/...`)로만** 한다. 푸시 전에 `npx tsc --noEmit -p .`와 관련 테스트가 통과하는지 확인한다.
- `.env*`, `artifacts/`, 테스트에 쓴 이미지는 커밋하지 않는다. `pnpm-lock.yaml`이 생기면 커밋하지 않는다.

### 12. 마지막 보고

세팅이 끝나면 아래를 표로 정리해 알려 줘.

- 클론 위치와 현재 브랜치
- 환경 변수 검사 결과 (값은 빼고 통과/실패만)
- Supabase 읽기 확인, QStash 개발 모드 확인(서명 없는 요청 401)
- 개발 서버 주소와 로그 위치
- 테스트 결과 (통과/실패 수, 실패한 파일과 원인)
- 9번 기능 확인 결과
- 소유자에게 요청해야 할 것 (계정, 면제 등록 등)

## 프롬프트 본문 끝 (여기까지 복사)

---

## 소유자가 미리 해 둘 일 (프롬프트 밖)

- [ ] 동업자 GitHub 계정을 저장소 collaborator로 초대
- [ ] Discord에 올린 환경 변수 메시지에 위 필수 값이 있는지 확인 (Supabase 3개, OpenAI)
- [ ] 동업자용 로그인 계정 생성(이메일·비밀번호 또는 Google 허용), 시간당 제한 면제가 필요하면 UUID를 면제 목록에 추가하는 SQL 실행
- [ ] Supabase Auth의 허용 리다이렉트 URL에 `http://localhost:1059/**`가 있는지 확인 (Google 로그인용)
- [ ] `qstash-job-queue` 브랜치를 GitHub에 푸시 (2026-11-16 기준 아직 로컬에만 있음)
