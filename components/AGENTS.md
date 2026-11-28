# components/ — 화면 조각

상위: [../AGENTS.md](../AGENTS.md) · 디자인: [../DESIGN.md](../DESIGN.md) (UI 작업 전 필수)

페이지가 조립하는 React 컴포넌트. 비즈니스 판단은 하지 않는다 — 서버 응답과 `lib/`의 표시용 계산만 쓴다.

## 다음 판단

| 요청 | 읽을 문서 |
| --- | --- |
| 3D 편집기, 작업실 탭, 생성 드로어, 스타일 선택, 사진→포즈 화면 | [pose-editor/AGENTS.md](./pose-editor/AGENTS.md) |
| 그 밖의 UI | 아래 표 + DESIGN.md |

## 폴더

| 경로 | 하는 일 |
| --- | --- |
| `ui/` | 공통 프리미티브: `button`(variant·size), `card`, `input`, `label`, `textarea`. **새 UI는 여기부터 재사용**, 바꾸면 전 화면 영향 |
| `home/` | 홈 피드·피드 상세·인기 포즈·FAQ |
| `characters/` | 캐릭터 카드·등록 폼·이미지 드롭 |
| `account/` | 마이페이지 패널(플랜·크레딧·사용·결제 내역·탈퇴), `format.ts` |
| `payments/` | `payapp-button.tsx` — 팝업 결제 흐름(`lib/payments/AGENTS.md`) |
| `legal/` | 약관 문서 렌더러(`policy-document`), 동의 체크박스, 쿠키 설정 버튼 |
| 루트 파일 | `nav`, `footer`, `profile-menu`, `workspace-layout`, `generation-provider`(생성 진행 전역 상태), `query-provider`, `analytics-provider`, `cookie-consent` |

## 규칙

- 색·크기·선택 상태·캡슐 버튼 패딩 등은 DESIGN.md를 따른다. 직접 색값 금지.
- 서버 데이터는 TanStack Query(`lib/data/queries.ts`)로 읽는다. 생성 진행은 `useGeneration()`.
- 에러 문구는 `lib/ui/friendly-error.ts`, 다이얼로그 포커스는 `lib/ui/use-dialog-focus.ts`, 실행 취소는 `lib/ui/use-undo-history.ts`.
- 클라이언트에서 보여 주는 잔액·플랜은 표시일 뿐이다. 버튼을 막는 것도 편의일 뿐, 최종 판단은 서버.
- 브라우저 `alert`/`confirm` 금지. 토스트는 sonner.

## 같이 바꿀 것

- `ui/` 변경: 사용하는 모든 화면을 확인(`grep -r "components/ui/<이름>"`).
- 문구에 금액·크레딧 규칙이 들어가면 `lib/payments/AGENTS.md`의 "같이 바꿀 것".
