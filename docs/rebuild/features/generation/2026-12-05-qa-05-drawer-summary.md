[루트 AGENTS.md](../../../../AGENTS.md) · [생성 README](README.md) · [QA 백로그](../../common/2026-12-05-ai-qa-backlog.md#qa-05-접힌-이미지-생성-설정의-스타일-요약-표시)

# QA-05 접힌 이미지 생성 설정의 스타일 요약 제거

## 문제

작업실 오른쪽 패널 아래의 이미지 생성 설정을 접어 두면, 펼침 탭 왼쪽 위에 `컬러 · 기본 · 배경 자동 · 추가 프롬프트` 같은 회색 요약 문구가 떴다. QA에서 이 문구를 없애 달라는 요청이 나왔다.

## 원인 분석

- 요약은 [generation-drawer.tsx](../../../../components/pose-editor/workshop/generation-drawer.tsx)에서 `summary` 문자열을 만들고, 접힌 상태(`!open`)일 때만 구분선 위에 `absolute`로 띄우는 `<p>` 한 줄로 그렸다.
- 펼침 탭 버튼(`aria-expanded`, `aria-controls`, `aria-label`), 펼침 상태 저장(`localStorage` `clicktoon:generation-drawer-open`), 설정 값(`style`, `autoBackground`, `extraPrompt`)은 요약과 따로 움직인다. 요약은 값을 보여 주기만 하고 아무 상태도 바꾸지 않았다.
- `PAINT_STYLES`, `TONES`는 이 파일에서 요약을 만들 때만 썼다.

## 해결 방안

- 접힌 상태의 요약 `<p>`와 `summary` 변수를 지웠다.
- 요약에만 쓰던 `PAINT_STYLES`, `TONES` import를 빼고 `CurrentStyle` 타입 import만 남겼다.
- 펼침 탭, 드로어 본문, 생성 버튼, props는 바꾸지 않았다. 바뀐 파일은 `generation-drawer.tsx` 하나다.

## 측정 방법과 성과

| 항목 | 방법 | 결과 |
| --- | --- | --- |
| 타입 | `npx tsc --noEmit` | 통과(`.next/types/` 기존 오류 외 없음) |
| 린트 | `npm run lint` | 통과(경고 0) |
| 단위 테스트 | `npm test` | 223개 중 219개 통과. 실패 4개(`test-guest-editor`, `test-pose-control-panel`, `test-ultimate-handle-ui`, `test-ultimate-pose-storage`)는 `localhost:1059` 개발 서버가 필요한 브라우저 테스트로, 서버 없이 실행해 연결 거부로 실패했다. 이번 변경과 관계없다 |
| 브라우저 확인 | `next dev --webpack -p 1062`, 시스템 Chrome 헤드리스(Playwright)로 비로그인 `/workshop`을 1280px·390px 폭에서 열었다 | 두 폭 모두 아래 결과가 같았다 |

브라우저에서 확인한 내용:

- 접힌 상태에서 `· 배경 자동|흰색` 요약 문구 0개.
- 접힘 → 키보드 Enter로 펼침: `aria-expanded` `false` → `true`, `aria-label` `생성 설정 접기`, `localStorage` 값 `1`, 본문의 `이미지 생성 설정` 제목 표시.
- 펼친 상태에서 자동 배경 스위치를 누르면 `aria-checked` `true` → `false`로 바뀌어 설정 값이 그대로 전달된다.
- 새로고침 후 펼침 상태(`aria-expanded=true`)가 복원되고, 클릭으로 다시 접힌다(`false`).

확인하지 못한 것: 실제 생성 요청에 스타일 값이 실리는지는 유료 AI 호출이라 실행하지 않았다. 이번 변경은 props와 `onGenerate` 경로를 건드리지 않았다.

## 남은 일

- [components/pose-editor/workshop/AGENTS.md](../../../../components/pose-editor/workshop/AGENTS.md)의 `generation-drawer.tsx` 설명에 아직 "요약"이 있다. 이번 작업은 파일 범위를 `generation-drawer.tsx`로 한정해 고치지 않았으니, 병합할 때 이 단어를 지운다.
- 백로그 QA-05 체크와 생성 README 문서 목록 추가는 공용 색인을 관리하는 쪽에서 반영한다.
