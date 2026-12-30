# components/pose-editor/workshop/ — 작업실 탭

루트: [../../../AGENTS.md](../../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

| 파일 | 하는 일 |
| --- | --- |
| `workshop-canvas.tsx` | 가운데 캔버스: 3D 장면, 관절 점, 출력 프레임, 결과 겹쳐 보기·비교, 툴바, 하단 가운데 고정 기즈모 바와 그 위 즉각 피드백 한 줄(도달 실패 > 장면 안내) |
| `workshop-loading.tsx` | 로딩 안내: 서버 HTML의 작업실 윤곽(`WorkshopFallback`)과 마네킹이 올 때까지의 문구(`PoseScene onReady`). 윤곽은 `page.tsx`·`workshop-canvas.tsx`와 상자 크기가 같아야 밀리지 않는다 |
| `gizmo-bar.tsx` | Q/W/E 조작 모드(아래 "조작 모드"): 기즈모 바와 "손발 끌기" 칩(IK/FK), 버튼별 호버 툴팁(`modeTip`·`ikTip`, W 노트 포함), 단축키 |
| `joint-overlay.tsx` | 3D 마네킹 위 관절 점(뼈 선 없음), 손·발·엉덩이 끌기(IK), W 축 화살표, 도달 실패 점선, 손·발 고정 유지(DOM SVG, 선택 인물만, 아래 "관절 점"·"끌기·고정") |
| `canvas-toolbar.tsx`, `bone-broken-icon.tsx` | 캔버스 툴바: 되돌리기·다시·사진 · 보기 ▾(관절 점 상시 표시, 손가락 점) · 관절 회전 제한(켜짐 lucide `Bone`, 꺼짐 부러진 뼈) / 결과 보기 · `?` 안내(모드 설명 포함). `?` 키로 안내, Esc로 메뉴 닫기. 보기 메뉴·안내는 `data-own-keys`라 안에서 Q/W/E가 모드를 바꾸지 않는다 |
| `adjust-tab.tsx` | 세부조정 탭: 편집할 인물 → 안쪽 탭 마네킹 / 카메라(인물 배치·렌즈 왜곡·비율·조명). 이전 모델 인물은 마네킹 탭에 "새 모델로 전환"만 |
| `mannequin-panel.tsx`, `body-map.tsx`, `joint-card.tsx`, `pose-tool-cards.tsx` | 마네킹 탭: 바디맵(몸 24점 + 손 지도 15점×2 = 리그 54관절 전부, 캔버스와 같은 `selection.bone`, 손목·발목 옆 자물쇠 4개 = 고정), 선택 관절 카드(축 슬라이더, 굽힘 슬라이더는 좌우 모두 왼쪽 끝 = 편 상태 0°, 저장 부호는 그대로, 관절·부위 초기화, W에서 움직이는 관절은 슬라이더 대신 위치(cm) 입력, 손·발은 "이 위치에 고정"), 손 모양, 포즈 도구. 관절 목록·이름은 `lib/pose/ultimate-rig-controls-map.ts`, 계산은 `lib/pose/ultimate-rig-tools.ts` |
| `pose-tab.tsx`, `pose-silhouette.tsx` | 포즈 탭: 프리셋·저장 자세, 막대 인형 아이콘 |
| `character-tab.tsx` | 피규어 슬롯과 캐릭터 배정(최대 2체) |
| `generation-drawer.tsx` | 그림 설정: 01 색칠 방식 · 02 그림체 · 03 배경(자동·흰색·투명 3택, 라디오 카드) · 04 더 원하는 것, 초기화, 생성 버튼(접힌 상태 요약 없음). 열면 `lg`에서 패널 전체를 덮고(패널 `aside`가 `relative`), 04는 목록 아래·버튼 위에 고정, 목록을 내려 스크롤하면 숨고 올리거나 끝에 닿거나 입력 중이면 보인다. `lg` 아래는 제자리에서 열린다 |
| `panel-resizer.tsx` | PC에서 캔버스와 패널 사이 경계. 끄는 동안 패널만 캔버스 위로 움직이고 놓을 때 한 번 너비를 정한다(3D를 프레임마다 다시 배치하지 않는다). 한계·저장은 `lib/pose/panel-width.ts`. 카드 목록은 `@container`라 패널이 넓으면 4칸 |
| `first-visit-guide.tsx` | 첫 방문 안내 말풍선 3개(인형 → 캐릭터 → 만들기 버튼). 화면을 막지 않고 한 번만 보인다(`clicktoon:workshop-guide-seen`). 사진 안내 창이 닫힌 뒤에 시작한다 |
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

## 관절 점 (`joint-overlay.tsx`)
- DOM SVG라 캡처·생성 이미지에 찍히지 않는다. 3D 객체로 바꾸면 `captureHide`가 필요하다. 결과 보기 중에는 숨긴다.
- 위치는 `PoseScene`의 `onFrame`(렌더 직후, 접지 반영)에서 ref로 SVG 속성만 고친다. 프레임마다 React state를 바꾸지 않는다. 점 크기는 `lib/pose/ultimate-rig-skeleton.ts`.
- 선택한 인물에만(인물이 하나면 선택이 없어도 그 인물). 기본은 몸 관절 점 전부(보기 "관절 점 상시 표시", 끄면 주요 13점 + 고른 부위). 손가락 점은 "손가락 점" 또는 손목·손가락을 고른 쪽 손만. 인물이 화면에서 작으면 점을 최대 55%까지 줄이되 누르는 영역(크기 + 7px, 터치 12px)은 그대로.
- 관절을 고르면 선택한 점만 불투명하고 나머지는 25%로 흐리다(고르지 않으면 전부 보통). 회전 링은 얇은 선(빨강 X·초록 Y·파랑 Z, `ultimate-rig-studio.tsx`).
- 겹치면 선택 > 손가락 > 끝점·엉덩이 > 주요 > 보조 순으로 위에 그리고 그 순서로 잡는다(점 안을 누른 것이 근처보다 먼저).
- hover한 점의 이름은 점 바로 위 말풍선(`data-point-tip`, 위 끝이면 아래)에 띄운다. 점을 hover·누르기·끄는 동안 `onPointActive(true)`라 캔버스 하단 안내가 숨는다. W(`moveMode`)에서는 끌 수 있는 손목·발목 점에 점선 테두리(`data-movable`), 나머지 점은 흐리게(선택 가능).
- 입력은 캔버스보다 먼저 받는다(래퍼 capture 리스너, 대상이 canvas일 때만). 누르기(이동 5px, 터치 8px 미만) = 선택. 끌 수 있는 점(아래 "끌기·고정")이 아닌 점에서 시작한 끌기·휠·핀치는 카메라로 간다. 점 위에 있는 동안 3D 히트는 `pointerBlocked`로 막는다. 회전 링은 `UltimateRigFigure handles="selected-rings"`(선택 관절만, 모든 관절, 실제 모드가 회전일 때만 — `PoseScene jointRings`).

## 끌기·고정 (`joint-overlay.tsx`)
- 끌 수 있는 점: Q가 아닐 때 엉덩이(IK·FK 모두, 몸 전체 이동), IK면 손목·발목(팔·다리 전체가 따라옴). 해석 IK(`lib/pose/ultimate-rig-limb-ik.ts`: 폴 벡터, 제한, 손·발의 세계 회전 유지)는 프레임마다 3D 장면만 고치고(ref), 놓을 때 한 번 `onRotateBone`·`onTransformFigure`로 넘긴다 = 끌기 한 번이 취소 한 단계. React state를 프레임마다 바꾸지 않는다.
- 엉덩이: `rootForHips` → 고정한 손·발을 세계 위치에 다시 맞춤 → 가장 낮은 정점으로 바닥 아래로 안 내려가게(`groundedRootY`, 바닥 = min(0, 시작 높이)). 스튜디오 접지는 `userData.reground()`로 다시 잰다. 관절 제한 때문에 고정한 손·발이 회전을 못 지키면(`solvePins`의 `turned`: 발목 굽힘 한계를 넘는 앉기 → 발끝이 바닥 아래로 → 접지가 몸을 들어 발이 핀에서 뜸 → 놓은 뒤 여러 프레임에 걸쳐 다시 풀리며 자세가 얕아지고 취소 단계·저장이 늘어짐) 엉덩이는 마지막으로 지켜진 자리와 포인터 사이에서 모든 핀이 지켜지는 가장 먼 곳에서 멈추고(이분 탐색), 다리 도달 실패 노트를 띄운다. 놓은 자세가 곧 고정점이라 놓은 뒤 움직이지 않는다.
- 닿지 않으면 목표까지 점선과 빨간 점선 원(`data-reach-line`/`data-reach-target`), 바 위 빨간 노트("팔이 닿지 않아요 …", `data-reach-miss`, 끄는 동안 유지). 위치 입력이 닿지 않으면 토스트.
- W에서 고른 끌 수 있는 관절에 세계 축 화살표 X 빨강·Y 초록·Z 파랑(`data-axis-arrow`). 화살표를 끌면 그 축으로만 움직인다(`lib/pose/axis-drag.ts`). 화면에서 26px보다 짧게 보이는 축(정면 시점의 Z)은 숨긴다. 점이 화살표보다 먼저 잡힌다.
- 고정(핀, `lib/pose/ultimate-rig-pins.ts`): 인물별, 인물 루트 기준 위치·회전. 편집기 상태(페이지 `pins`)라 저장·URL·생성 입력에 없다. 취소 이력은 `{pose, pins}`를 함께 기록한다. IK에서만 작동(FK에서는 흐린 자물쇠, IK로 돌아오면 그 자리에서 다시 고정). 다른 것이 팔다리를 움직이면(가슴·엉덩이 슬라이더, 인물 회전) 렌더 직후 그 팔다리를 다시 핀에 맞추고, 팔다리 자체 각도가 바뀌면 핀이 따라간다. 장면이 페이지의 자세를 다 반영하기 전 프레임(`sceneShows`)에는 맞추지 않는다(취소가 옛 뼈로 다시 풀리는 것 방지). 카드 슬라이더는 렌더 시점의 자세 전체가 아니라 최신 자세에 그 관절만 바꿔 넘긴다(`onChange(current => …)`): 다시 풀린 팔다리 각도가 아직 카드에 안 들어온 상태에서 슬라이더를 연달아 누르면 옛 각도로 덮여 "팔다리를 직접 바꿨다"로 읽히고 핀이 손을 따라가 버렸다(2026-12-09). 프리셋·저장 장면·2인 프리셋·사진 자세·이어하기는 그 인물의 핀을 푼다. 인물을 바꿔도 핀은 그 인물에 남고 다른 인물을 고른 동안은 쉰다.

## 조작 모드 (`gizmo-bar.tsx`)
- 모드·IK/FK는 편집기 상태(페이지), 저장하지 않는다. 새로고침하면 기본(E, IK)으로 돌아간다.
- Q 선택: 점은 고르기만, 링 없음, 끌기 없음(점에서 시작한 끌기는 시점 회전). W 이동: 끌 수 있는 점 끌기, 축 화살표, 링 없음, 끌 수 있는 점 강조. 이동이 안 되는 관절에서는 회전으로 대신하되(링 표시) **W 버튼은 눌린 채** 두고, W 툴팁의 노트(`data-note`)로 알린다(토스트 금지: 바에서 멀리 뜬다). E 회전: 링 + 점 끌기.
- 바 오른쪽 "손발 끌기" 칩(`data-ik-chip`, 켜짐 = IK, 꺼짐 = FK. 화면 글자에는 IK·FK를 쓰지 않는다)이 보기 메뉴의 "손·발 점 드래그"를 대체했다(같은 상태, 기획·프로토타입이 바에 둔다). FK: 손목·발목도 링으로만 돌리고 고정이 쉰다, 엉덩이는 여전히 끈다.
- 바는 새 리그 인물이 화면에 있으면 관절 선택과 무관하게 항상 캔버스 하단 가운데에 고정, 결과 보기 중엔 숨김. DOM이라 캡처에 없다. 버튼 `aria-pressed`는 고른 모드, 모바일·터치 44px.
- 모드 설명은 캔버스에 계속 띄우지 않고 **버튼 호버 툴팁**(`data-bar-tip`, 2026-12-09 사용자 결정)에만 둔다. Q/W/E는 모드 설명 + 단축키 + 선택 상태 한 줄(W: 이동 안 되는 관절의 노트, E: 손가락, 2인 장면 인물 선택 전 안내), 손발 끌기 칩은 라벨 그대로 두고 지금 상태에서 끌기가 하는 일(`ikTip`, joint-overlay의 `canMove`·핀·엉덩이와 맞춘다). 툴팁은 바 위 가운데(`max-w min(22rem, 100cqw-1.5rem)`, 390에서도 캔버스 안), `pointer-events-none`, 마우스 hover(`pointer-fine`)·키보드 포커스(`:focus-visible`)에만 보이고 `aria-describedby`로 연결한다. 바 버튼에 `title`을 두지 않는다(이중 툴팁). 터치 화면은 hover가 없어 툴팁이 뜨지 않는다(탭 뒤 붙어 남는 것 방지) — 같은 설명은 `?` 안내에 있다.
- 바 위 한 줄(`data-canvas-hint`)은 즉각 피드백만: 도달 실패(빨강, 폰 포함)와 장면 안내(발밑 링·링 hover, PC만). 바의 흐름 밖(`absolute bottom-full`)이라 바를 움직이지 않는다. 한 줄 말줄임, `pointer-events-none`(아래 점·휠·핀치 통과).
- 단축키는 `event.code`(KeyQ/W/E, 한글 입력기의 ㅂ·ㅈ·ㄷ 포함. 페이지의 Ctrl+Z/Y/S도 `event.code`). Ctrl·Meta·Alt 조합, 입력란·contenteditable, `[role=dialog]`·`[role=menu]`·`[data-own-keys]` 안, 열린 모달·메뉴가 있으면 무시. 새 리그 인물이 없거나 결과 보기 중이면 듣지 않는다.
- 캔버스 툴바 버튼(36px)은 터치 화면에서 보이지 않는 테두리로 44px까지 눌린다(`pointer-fine:after:hidden`).

## 같이 바꿀 것
- 툴바·세부조정 구성: `scripts/test-pose-control-panel.cjs`.
- 관절 점: `scripts/test-joint-overlay-ui.cjs`(브라우저), `scripts/test-ultimate-joint-segments.cjs`(GLB 대조).
- 조작 모드·기즈모 바: `scripts/test-gizmo-modes-ui.cjs`(브라우저: 버튼별 툴팁 문구·W 노트·IK/FK 상태 문구, 상시 칩·`title` 없음, 끌기, 바 위치 불변, 1024 패널 접힘, 390 포커스 툴팁 폭. `SCREENSHOT_DIR`을 주면 스크린샷).
- 끌기·고정: `scripts/test-pose-ik-pins-ui.cjs`(브라우저: 축 화살표, 위치 입력, 도달 실패, 엉덩이·접지, 고정, IK/FK, 끌기당 취소 1단계, Ctrl+ㅋ, 390 터치 44px), 계산은 `lib/pose/AGENTS.md`의 테스트.
- 생성 서랍: `scripts/test-generation-drawer-ui.cjs`(브라우저: 덮기, 프롬프트 고정·숨김).
- `scripts/test-workshop-tabs.cjs`, `lib/providers/prompt.ts`.
