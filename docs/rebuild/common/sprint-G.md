# 스프린트 G · 디자인 시스템·화면 QA 결과

적은 날: 2026-12-18

[인계 문서 G](2026-12-17-session-handoff.md#g--디자인-시스템화면-qa)와 [품질 조사 1번](2026-12-16-quality-research.md#구현-순서와-판정)에 따라 공통 UI와 로그인·가입·홈 피드를 [DESIGN.md](../../../DESIGN.md) 개편 기준에 맞췄다. 기준 SHA는 `7479703`, 브랜치는 `sprint/design`, 작업 위치는 `/tmp/ct18/design`이다. 커밋하지 않았고 변경은 작업 트리에 그대로 있다.

## 한 일

- **공통 UI** — Button·Input·Textarea를 `rounded-md`, 작은 버튼을 `rounded`, Card를 `rounded-lg`로 바꿨다. Label의 넓은 자간을 지웠다. 버튼 높이·포커스 링·variant·size 이름은 그대로다.
- **중복 제거** — 공통 버튼 위에 `rounded-md`를 다시 적던 13곳(확인 창 2, 내 작품 상세 3, 제목 입력 1, 프로필 6, 관리자 사용량 1)에서 그 클래스만 지웠다.
- **자간** — 16개 파일 19회 가운데 요금제 1회를 뺀 15개 파일 18회를 지웠다.
- **로그인·가입** — 직접 지정 색 2곳을 토큰으로 바꿨다. 가입 안내 줄·오류 문구·메일 확인 안내를 왼쪽 정렬로 바꿨다. 오류 상자는 `rounded-md`, 메일 확인 상자와 약관 동의 상자는 `rounded-lg`다.
- **홈 피드 오버레이** — `app/globals.css`에 `--gradient-scrim`을 추가하고 호버 오버레이와 "운영 예시" 표시를 `--foreground` 기준으로 바꿨다.
- **문서** — DESIGN.md 2장 오버레이 규칙과 9장 현황표를 코드에 맞게 고쳤다.
- **테스트** — `scripts/test-design-system.cjs`(소스 대조 12건), `scripts/test-design-system-ui.cjs`(브라우저, 1280px·390px)를 추가했다.

## 결정과 이유

- **오버레이 마지막 단계는 80%.** DESIGN.md는 `/0 → /60`을 예로 들지만 같은 문서의 "가장 밝은 지점에서 4.5:1"과 부딪힌다. 흰 그림 위 흰 글자 대비는 `--foreground` 65%에서 3.94:1, 70%에서 4.51:1, 80%에서 6.01:1이다(기존 `black/65`는 6.98:1). 여유를 두어 80%로 정하고 DESIGN.md 문구를 고쳤다. "운영 예시" 표시도 같은 이유로 80%다(`black/55`는 4.76:1, `--foreground` 55%는 3.04:1).
- **로그인 브랜드 면은 가운데 유지.** 로고와 그 아래 한 줄은 그림과 캡션 한 묶음으로 보고 그대로 두었다. 왼쪽 정렬로 바꿀지는 사람이 정한다(아래 사람 확인 1번).
- **작은 버튼의 `rounded-md` 덮어쓰기 3곳을 지웠다.** 프로필의 "다시 불러오기" 버튼은 6px에서 4px가 된다. DESIGN.md의 작은 버튼 기준이다.
- **영문 대문자 머리말(WELCOME TO CLICKTOON 등)은 자간만 지웠다.** 문구와 색은 바꾸지 않았다.
- **글꼴은 손대지 않았다.** Pretendard는 새 파일 취득 승인과 라이선스 기록이 먼저이고, 연결 지점이 루트 레이아웃이라 이번 범위 밖이다.
- **결제 화면 3개(F 소유)는 손대지 않았다.** `components/payments/payapp-button.tsx`, `app/(app)/pricing/page.tsx`, `components/account/plan-panel.tsx`. 공통 Button·Card를 쓰는 부분은 둥글기가 함께 바뀐다.
- **`README.md` 색인, TODO, 동기화 체크리스트는 고치지 않았다.** 반영할 문구는 아래에 적었다.

## 변경 전후

브라우저 값은 같은 스크립트로 같은 서버 조건에서 잰 값이다. 변경 전 값은 변경분을 잠시 되돌려 측정한 뒤 같은 패치를 다시 적용했다(패치 해시 일치 확인).

| 항목 | 변경 전 | 변경 후 |
| --- | --- | --- |
| 로그인·가입 버튼, 입력 둥글기 | 12px | 6px |
| 로그인·가입 버튼, 입력 높이 | 48px | 48px |
| 입력 라벨 자간 | 0.3px | normal |
| 머리말(WELCOME TO CLICKTOON, JOIN CLICKTOON) 자간 | 1.92px | normal |
| 로그인 브랜드 문구 자간 | 0.35px | normal |
| "이메일로 가입하기"·"로그인" 안내 줄 정렬 | center | start |
| 홈 카드 호버 오버레이 | 검정 5% → 20% → 65% | `--foreground` 5% → 25% → 80% |
| "운영 예시" 표시 배경 | 검정 55% | `--foreground` 80% |
| 가로 넘침(로그인·가입·홈, 1280px·390px) | 0px | 0px |
| 넓은 자간(`app`·`components` TSX) | 16개 파일 19회 | 1개 파일 1회(요금제) |
| 공통 버튼 위 중복 `rounded-md` | 13곳 | 0곳 |
| `scripts/test-design-system.cjs` | 3 통과 / 9 실패 | 12 통과 / 0 실패 |
| `scripts/test-design-system-ui.cjs` | 실패(둥글기 12px 등) | 통과 |

## 실행한 검사와 결과

환경: Node v23.6.0, macOS, 시스템 Chrome(headless). 서버는 포트 1062의 `next dev`. 이 체크아웃에는 env 파일이 없어, 닿지 않는 로컬 주소(`http://127.0.0.1:9`)와 자리표시 키를 실행 환경 변수로만 넘겼다. 브라우저 테스트는 로컬 서버 밖 요청을 모두 막는다.

| 검사 | 결과 |
| --- | --- |
| `node --test scripts/test-design-system.cjs` | 12/12 통과 |
| `TEST_BASE_URL=http://localhost:1062 node scripts/test-design-system-ui.cjs` | 통과(로그인·가입·홈 × 1280px·390px) |
| `npx tsc --noEmit` | 통과 |
| `npm run lint` | 통과 |
| `TEST_BASE_URL=http://localhost:1062 npm test` | 557건 중 556 통과, 0 실패, 1 건너뜀 |

건너뛴 1건은 기존 테스트의 자체 조건부 건너뜀("mapping points to unique GLB bone nodes…")이며 이번 변경과 무관하다.

재현:

```sh
cd /tmp/ct18/design
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:9 NEXT_PUBLIC_SUPABASE_ANON_KEY=local-placeholder \
  NEXT_PUBLIC_SITE_URL=http://localhost:1062 npx next dev -p 1062
node --test scripts/test-design-system.cjs
TEST_BASE_URL=http://localhost:1062 SCREENSHOT_DIR=<폴더> node scripts/test-design-system-ui.cjs
env -u VISUAL_RAG_AB_OUTPUT_DIR -u UPDATE_REFERENCE_POSE_FIXTURE TEST_BASE_URL=http://localhost:1062 npm test
```

## 기존 테스트가 다루던 범위

- 변경 전에는 둥글기·자간·색 토큰·정렬을 단언하는 테스트가 없었다(`scripts/test-*`에서 `tracking-`, `rounded-xl`, `from-black` 검색 0건).
- 화면 동작은 기존 브라우저 테스트(`test-generation-drawer-ui`, `test-gizmo-modes-ui`, `test-joint-overlay-ui`, `test-head-chain-ui`, `test-pose-ik-pins-ui`, `test-guest-editor` 등)가 다루며 전체 실행에서 모두 통과했다. 이 테스트들은 위치·동작을 보고 모양은 보지 않는다.
- 품질 조사의 기존 79건(결제·장면 복원·사진·생성·피드백)은 전체 실행에 포함되어 통과했다. 새 테스트는 79건과 따로 센다.

## 새 테스트의 조건과 성공 사례

`scripts/test-design-system.cjs` — 소스만 읽는다.

| 조건 | 성공 사례 |
| --- | --- |
| DESIGN.md 2장 표의 색 16개 | `app/globals.css`의 `:root` 값과 모두 같다 |
| 공통 UI 둥글기 | Button `rounded-md`·`rounded`만, Input·Textarea `rounded-md`만, Card `rounded-lg`만 |
| 버튼 크기 | `h-9`·`h-8`·`h-10`·아이콘 `h-9 w-9`, 포커스 링 유지 |
| 호출부 | `<Button>`·`buttonVariants()`에 `rounded-md`를 다시 적지 않는다 |
| 자간 | 결제 화면 3개 밖에서 `tracking-wide*`·양수 임의 자간 0회, Label에 자간 없음 |
| 로그인·가입·동의 화면 색 | 16진수와 `black`/`white` 유틸리티 0회 |
| 로그인·가입·동의 화면 정렬 | `text-center`는 로그인 브랜드 묶음 1곳뿐 |
| 로그인·가입 모양 | `rounded-xl`·`2xl`·`3xl`·`full` 0회 |
| 홈 피드 오버레이 | 검정 그라데이션 없음, `--gradient-scrim`이 `--foreground`만으로 정의됨 |
| 오버레이 대비 | 마지막 단계에서 흰 그림 위 흰 글자 4.5:1 이상, 아래로 갈수록 진해짐 |
| "운영 예시" 표시 대비 | 흰 그림 위 4.5:1 이상 |
| 기본 대비 | accent 위 흰 글자, 바탕 위 muted·foreground 모두 4.5:1 이상 |

`scripts/test-design-system-ui.cjs` — 실행 중인 로컬 앱 필요. 로그인하지 않고 아무것도 보내지 않는다.

| 화면 | 조건(1280px, 390px 각각) |
| --- | --- |
| 로그인 | 버튼·입력 6px, 높이 40px 이상, 라벨·머리말·브랜드 문구 자간 normal, 브랜드 문구 색이 accent, 가입 안내 줄 왼쪽 정렬, 가로 넘침 0, Tab으로 이메일 → 비밀번호 이동과 포커스 링, 빈 폼은 제출 비활성 |
| 가입 | 버튼·입력 6px, 머리말 자간 normal, 로그인 안내 줄 왼쪽 정렬, 가로 넘침 0, 동의 체크 0개(테스트가 체크하지 않음)와 제출 비활성, 비밀번호 불일치 문구가 떠도 가로 넘침 0 |
| 홈 | 오버레이가 검정이 아닌 그라데이션, "운영 예시" 배경이 검정이 아님, 가로 넘침 0 |

## 확인한 것과 가정한 것

| 항목 | 근거 | 구분 |
| --- | --- | --- |
| 로그인·가입·홈 예시 카드 모양 | 브라우저 측정값과 스크린샷(1280px, 390px) | 확인 |
| 작업실·캐릭터 모음 가로 넘침 0, 넓은 자간 0 | 익명 상태 브라우저 측정과 스크린샷 | 확인 |
| 키보드 초점 이동과 링(로그인) | 브라우저 테스트 | 확인 |
| 공통 Button·Input·Textarea·Card를 쓰는 34개 파일 전체 | 클래스 변경만 대조, 화면은 위 5개만 열어 봄 | 가정 |
| 로그인이 필요한 화면(내 작품, 마이페이지, 캐릭터 상세·만들기, 프로필 설정, 관리자) | 로컬에 인증·DB가 없어 열지 못함 | 미확인 |
| 요금제·결제 버튼·플랜 패널 | F 소유. 로컬에서는 서버 자격 증명이 없어 요금제가 열리지 않음 | 미확인 |
| 확인 창, 내 작품 상세 창의 버튼 | 지운 클래스가 새 기본값과 같아 결과가 같다고 판단 | 가정 |
| 실제 모바일 기기 터치, 사진 위 오버레이의 체감 | 헤드리스 Chrome만 사용 | 미확인 |

## 남은 예외 사례

2026-12-18 소스 집계다. 이번에 고치지 않았다.

| 항목 | 남은 양 | 비고 |
| --- | --- | --- |
| 넓은 자간 | 1회 | `app/(app)/pricing/page.tsx:42`. F 계약 뒤 |
| 화면에서 직접 쓴 `rounded-2xl`·`rounded-3xl` | 58줄, 33개 파일 | 카드·패널·빈 상태 상자 |
| `black`/`white` 유틸리티 | 64줄, 30개 파일 | 다이얼로그 배경막, 캔버스 도구 막대, 결과 툴바 등 |
| 16진수 직접 지정 | 41줄, 15개 파일 | 툴팁 `#1a1523`, 안내 `#403748`, 좋아요 `#ff8fa0`, 실루엣 `#4c7df0` 등 |
| `text-center` | 40줄, 28개 파일 | 카드 캡션 포함. 요금제, 결제 결과, 빈 상태는 규칙 위반 후보 |
| 반 단계 간격(`1.5` 등) | 10줄, 5개 파일 | "새로 쓰지 않는다" 대상 |
| 컬러 이모지 | 2곳 | `app/(app)/workshop/page.tsx`의 시연 모드 문구(🎬) |
| 글꼴 | Geist | Pretendard 미적용 |
| 표시용 이미지 | JPG 유지 | WebP 전환 미착수 |
| 공통 컴포넌트를 쓰지 않는 버튼 | 미집계 | 작업실 도구 막대의 캡슐 버튼 등. 캡슐 예외인지 판단 필요 |

## 사람이 확인할 것

1. 로그인 브랜드 면의 로고와 한 줄 문구를 가운데로 둘지, 왼쪽 정렬로 바꿀지.
2. 홈 카드 호버 오버레이가 80%에서 너무 어둡지 않은지(실제 작품 위에서). 낮추려면 70%가 4.5:1 하한이다.
3. 로그인이 필요한 화면을 PC와 390px에서 열어 각진 버튼·입력·카드가 어색한 곳이 없는지: 내 작품 상세 창, 마이페이지, 캐릭터 만들기, 프로필 설정, 확인 창.
4. 요금제와 결제 창(F 통합 뒤): 공통 둥글기 변경이 반영된 모습과 남은 자간 1회.
5. 실제 휴대폰에서 로그인·가입 입력과 버튼 터치, 키보드가 올라왔을 때 하단 안내 줄.
6. Pretendard 파일 취득과 라이선스 기록 승인 여부.
7. 영문 대문자 머리말(WELCOME TO CLICKTOON, MY CHARACTERS 등)을 유지할지, 한글 한 줄(`text-xs text-[var(--muted)]`)로 바꿀지.

## 변경 파일

- 공통 UI: `components/ui/{button,input,textarea,card,label,confirm-dialog}.tsx`
- 전역 CSS: `app/globals.css`(`--gradient-scrim` 추가)
- 화면: `app/login/page.tsx`, `app/signup/page.tsx`, `components/legal/agreement-fields.tsx`, `components/home/composition-feed.tsx`
- 중복 둥글기 제거: `components/result-detail-dialog.tsx`, `components/result-title-form.tsx`, `components/profile/{creator-profile-view,profile-settings}.tsx`, `app/(app)/admin/ai-usage/page.tsx`
- 자간 제거: `app/(app)/characters/page.tsx`, `app/(app)/characters/[id]/page.tsx`, `app/(app)/gallery/page.tsx`, `app/(app)/me/page.tsx`, `components/pose-editor/{bone-panel,canvas-size,duo-presets-panel,figure-controls,pose-presets,render-mode,scene-figures,ultimate-duo-presets-panel}.tsx`
- 문서: `DESIGN.md`, 이 문서
- 테스트(신규): `scripts/test-design-system.cjs`, `scripts/test-design-system-ui.cjs`

## 다른 세션에 필요한 것

- **F** — 요금제 머리말의 `tracking-[0.14em]`을 지우면 `scripts/test-design-system.cjs`의 `OWNED_BY_PAYMENTS` 목록에서 세 파일을 빼도 된다. 요금제의 가운데 정렬 문구 3곳은 DESIGN.md 4장 기준 왼쪽 정렬 대상이다.
- **I** — 홈 피드 카드의 오버레이 클래스가 `bg-[image:var(--gradient-scrim)]`으로 바뀌었다. 같은 파일을 고칠 때 이 클래스와 "운영 예시" 표시의 80%를 유지한다.
- **통합 담당** — `npm test`에 브라우저 테스트 1개가 늘었다(로컬 서버 필요, 약 6초).

## 공용 문서에 반영할 문구

직접 고치지 않았다. 통합 때 반영한다.

- [동기화 체크리스트](../features/design-system/README.md#개편-동기화) — "공통 UI" 완료 표시. "자간·정렬"은 "요금제 1회와 요금제·결제 결과의 가운데 정렬 남음"으로, "색상·오버레이"는 "로그인·홈 피드 완료, 그 밖의 직접 색 105줄 남음"으로 고친다.
- [문서 목록](README.md) — 이 문서 한 줄 추가: "스프린트 G 디자인 시스템 동기화 결과와 남은 예외".

## 되돌리는 방법

커밋 전이므로 `git checkout -- .`로 추적 파일을 되돌리고 새 파일 3개(`scripts/test-design-system.cjs`, `scripts/test-design-system-ui.cjs`, 이 문서)를 지운다. DB·저장 데이터·env 변경은 없다.
