# components/pose-editor/workshop/ — 작업실 탭

루트: [../../../AGENTS.md](../../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

| 파일 | 하는 일 |
| --- | --- |
| `workshop-canvas.tsx` | 가운데 캔버스: 3D 장면, 관절 점·뼈 선, 출력 프레임, 결과 겹쳐 보기·비교, 툴바, 하단 가운데 고정 기즈모 바와 그 위 안내 한 줄(W 노트 > 장면 안내 > 모드 안내) |
| `gizmo-bar.tsx` | Q/W/E 조작 모드(아래 "조작 모드"): 기즈모 바, 모드별 안내 문구·W 노트, 단축키 |
| `joint-overlay.tsx` | 3D 마네킹 위 관절 점·뼈 선(DOM SVG, 선택 인물만, 아래 "관절 점·뼈 선") |
| `canvas-toolbar.tsx`, `bone-broken-icon.tsx` | 캔버스 툴바: 되돌리기·다시·사진 · 보기 ▾(관절 점 상시 표시, 손가락 점, 손·발 점 드래그) · 관절 회전 제한(켜짐 lucide `Bone`, 꺼짐 부러진 뼈) / 결과 보기 · `?` 안내(모드 설명 포함). `?` 키로 안내, Esc로 메뉴 닫기. 보기 메뉴·안내는 `data-own-keys`라 안에서 Q/W/E가 모드를 바꾸지 않는다 |
| `adjust-tab.tsx` | 세부조정 탭: 편집할 인물 → 안쪽 탭 마네킹 / 카메라(인물 배치·렌즈 왜곡·비율·조명). 이전 모델 인물은 마네킹 탭에 "새 모델로 전환"만 |
| `mannequin-panel.tsx`, `body-map.tsx`, `joint-card.tsx`, `pose-tool-cards.tsx` | 마네킹 탭: 바디맵(몸 24점 + 손 지도 15점×2 = 리그 54관절 전부, 선택 전용, 캔버스와 같은 `selection.bone`), 선택 관절 카드(축 슬라이더, 굽힘 슬라이더는 좌우 모두 왼쪽 끝 = 편 상태 0°, 저장 부호는 그대로, 관절·부위 초기화), 손 모양, 포즈 도구. 관절 목록·이름은 `lib/pose/ultimate-rig-controls-map.ts`, 계산은 `lib/pose/ultimate-rig-tools.ts` |
| `pose-tab.tsx`, `pose-silhouette.tsx` | 포즈 탭: 프리셋·저장 자세, 막대 인형 아이콘 |
| `character-tab.tsx` | 피규어 슬롯과 캐릭터 배정(최대 2체) |
| `generation-drawer.tsx` | 이미지 생성 설정: 01 채색 유형 · 02 표현 방식 · 03 배경(자동·흰색·투명 3택, 라디오 카드) · 04 추가 프롬프트, 초기화, 생성 버튼(접힌 상태 요약 없음) |
| `style-picker.tsx` | 01·02 그림 카드, `styleSample()`(옛 스타일 예시 포함) |
| `light-presets.tsx` | 조명 프리셋 |
| `result-toolbar.tsx` | 결과 다운로드·공개·재시도, 결과 평가(`components/result-feedback.tsx`, 내 작품과 같은 값) |
| `save-scene-dialog.tsx` | 장면·자세 저장 창(태그, 공개) |
| `resume-generation-dialog.tsx` | 로그인 전 생성 요청을 로그인 후 이어서 생성할지 묻는 창(자동 생성 금지) |

## 규칙
- 생성 설정 기획 원본: `docs/request-dev/image-style-request`. 섹션 번호·구분선·선택 카드 모양은 DESIGN.md.
- 스타일 목록은 `lib/pose/paint-styles.ts`에서만 가져온다. 여기 하드코딩 금지.
- 새 설정 항목은 `types/pose.ts`(optional) → 작업실 저장 설정 → 피드 상세(`components/home/feed-detail.tsx`)까지 이어 준다.

- 마네킹 탭의 모든 편집은 선택 인물의 `ultimateRigPose` 전체를 새로 넘긴다(`onChange`). 회전은 오일러 채널을 직접 고치고 쿼터니언을 거치지 않는다(분석 문서 4.2). 보기 옵션·패널 접기·포즈 복사본은 편집기 상태라 저장하지 않는다.
- "초기화"는 `base` 프리셋(팔 내린 기본 서기)으로 간다. 첫 화면·`DEFAULT_POSE`는 T 포즈 그대로.
- 바디맵의 팔다리 선은 그 마디를 움직이는 관절 쪽이 두껍다(위팔 어깨, 아래팔 팔꿈치, 허벅지 골반, 정강이 무릎). 약지·소지는 중지를 따라가지 않는다(2026-12-08 결정).

## 관절 점·뼈 선 (`joint-overlay.tsx`)
- DOM SVG라 캡처·생성 이미지에 찍히지 않는다. 3D 객체로 바꾸면 `captureHide`가 필요하다. 결과 보기 중에는 숨긴다.
- 위치는 `PoseScene`의 `onFrame`(렌더 직후, 접지 반영)에서 ref로 SVG 속성만 고친다. 프레임마다 React state를 바꾸지 않는다. 선 목록·점 크기는 `lib/pose/ultimate-rig-skeleton.ts`.
- 선택한 인물에만(인물이 하나면 선택이 없어도 그 인물). 기본은 몸 관절 점 전부(보기 "관절 점 상시 표시", 끄면 주요 13점 + 고른 부위). 손가락 점은 "손가락 점" 또는 손목·손가락을 고른 쪽 손만. 인물이 화면에서 작으면 점을 최대 55%까지 줄이되 누르는 영역(크기 + 7px, 터치 12px)은 그대로.
- 겹치면 선택 > 손가락 > 끝점·엉덩이 > 주요 > 보조 순으로 위에 그리고 그 순서로 잡는다(점 안을 누른 것이 근처보다 먼저).
- hover한 점의 이름은 점 바로 위 말풍선(`data-point-tip`, 위 끝이면 아래)에 띄운다. 점을 hover·누르기·끄는 동안 `onPointActive(true)`라 캔버스 하단 안내가 숨는다. W(`moveMode`)에서는 끌 수 있는 손목·발목 점에 점선 테두리(`data-movable`), 나머지 점은 흐리게(선택 가능).
- 입력은 캔버스보다 먼저 받는다(래퍼 capture 리스너, 대상이 canvas일 때만). 누르기(이동 5px, 터치 8px 미만) = 선택. 손목·발목(손·발 점 드래그 켜짐, 선택 모드 아님)은 끌면 카메라 평면 IK. 다른 점에서 시작한 끌기·휠·핀치는 카메라로 간다. 점 위에 있는 동안 3D 히트는 `pointerBlocked`로 막는다. 회전 링은 `UltimateRigFigure handles="selected-rings"`(선택 관절만, 모든 관절, 실제 모드가 회전일 때만 — `PoseScene jointRings`).

## 조작 모드 (`gizmo-bar.tsx`)
- 편집기 상태(`WorkshopCanvas`), 저장하지 않는다. 새로고침하면 기본으로 돌아간다. 기본은 **E 회전**: 모드가 생기기 전 동작(선택 관절의 링 + 손목·발목 끌기)과 같다.
- Q 선택: 점은 고르기만, 링 없음, 손·발 끌기 없음(점에서 시작한 끌기는 시점 회전). W 이동: 손목·발목 끌기(IK), 링 없음, 끌 수 있는 점 강조. 이동이 안 되는 관절(손목·발목 외, 또는 "손·발 점 드래그" 꺼짐)에서는 회전으로 대신하되(링 표시) **W 버튼은 눌린 채** 두고, 바 바로 위 W 노트로 알린다(토스트 금지: 바에서 멀리 뜬다). E 회전: 링 + 손목·발목 끌기.
- "손·발 점 드래그"를 끄면 어느 모드에서도 끌기가 없고, W는 E처럼 동작한다(노트 표시).
- 바는 새 리그 인물이 화면에 있으면 관절 선택과 무관하게 항상 캔버스 하단 가운데에 고정, 결과 보기 중엔 숨김. DOM이라 캡처에 없다. 버튼 `aria-pressed`는 고른 모드, 모바일·터치 44px.
- 안내 한 줄은 바 위, 바의 흐름 밖(`absolute bottom-full`)이라 길이·유무가 바를 움직이지 않는다. 한 줄 말줄임, `pointer-events-none`(아래 점·휠·핀치 통과). 폰 폭(<640px)에서는 W 노트만 보인다.
- 단축키는 `event.code`(KeyQ/W/E, 한글 입력기의 ㅂ·ㅈ·ㄷ 포함). Ctrl·Meta·Alt 조합, 입력란·contenteditable, `[role=dialog]`·`[role=menu]`·`[data-own-keys]` 안, 열린 모달·메뉴가 있으면 무시. 새 리그 인물이 없거나 결과 보기 중이면 듣지 않는다.
- 엉덩이 끌기·이동 화살표·위치(cm) 입력·IK/FK 칩은 아직 없다(분석 문서 9장).

## 같이 바꿀 것
- 툴바·세부조정 구성: `scripts/test-pose-control-panel.cjs`.
- 관절 점·뼈 선: `scripts/test-joint-overlay-ui.cjs`(브라우저), `scripts/test-ultimate-joint-segments.cjs`(GLB 대조).
- 조작 모드·기즈모 바: `scripts/test-gizmo-modes-ui.cjs`(브라우저: W 노트·끌기, 바 위치 불변, 1024 패널 접힘, 390. `SCREENSHOT_DIR`을 주면 스크린샷).
- `scripts/test-workshop-tabs.cjs`, `lib/providers/prompt.ts`.
