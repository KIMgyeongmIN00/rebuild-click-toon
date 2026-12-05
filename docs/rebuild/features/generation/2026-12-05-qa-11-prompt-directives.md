# QA-11 생성 프롬프트 지시 점검 · 피규어 수 · 구도 · 명암

2026-12-05 · 브랜치 `fix/qa-11-prompt-directives` · 관련: [QA 백로그 QA-11](../../common/2026-12-05-ai-qa-backlog.md), [포즈 정확도 로드맵 "먼저 바로잡을 문제"](2026-12-04-pose-accuracy-roadmap.md)

## 문제

1. **같은 캐릭터를 두 체에 배정하면 1인 프롬프트가 나갔다.** 장면에는 마네킹이 둘인데 프롬프트는 "a plain light-gray 3D mannequin", "the character in the new pose"라고 한 명만 지시했다. 위치 매핑 줄도 빠져서 어느 마네킹을 따라야 하는지 알려 주지 않았다.
2. **반신과 전신 캡처가 같은 프롬프트를 냈다.** 카메라만 바꾼 두 요청의 `buildPrompt` 결과가 글자 하나까지 같았다. 보이는 부위, 잘리는 위치, 화면 점유율을 지시하지 않았다.
3. **스타일과 공통 문장이 명암 지시에서 부딪혔다.** 플랫 채색은 "no shading, no gradients"인데 공통 조명 문장은 "Cast shadows accordingly.", OUTPUT은 "light/shadow shading"을 요구했다.
4. **추가 지시가 고정된 구도를 덮어쓸 수 있었다.** 사용자 추가 지시가 끝에 그냥 붙어서, 작업실의 자세·구도·매핑과 충돌할 때 어느 쪽을 따를지 정해져 있지 않았다.

## 원인 분석

| 문제 | 위치(수정 전 `ff266d5`) | 원인 |
| --- | --- | --- |
| 1 | `lib/providers/prompt.ts:94-95` | `n = characters.length`로 `multi`를 정했다. `characters`는 `lib/generation/figures.ts:16`의 `characterIdsFromPose`가 중복을 지운 고유 캐릭터 목록이다. 레퍼런스 번호에 맞는 값을 장면 설명과 OUTPUT 인원수에도 썼다. 1인 분기(`prompt.ts:129-136`)에는 매핑 줄이 없다. |
| 2 | `lib/providers/prompt.ts:80-184`, `lib/generation/figures.ts:64-68` | `buildPrompt`는 카메라·구도 값을 읽지 않는다. `PromptFigure`에는 위치 서술(`descriptor`)과 색만 있었다. 캡처 layout의 새 `landmarks` 필드(`types/pose.ts`의 `figureLayoutSchema`)도 프롬프트까지 전달되지 않았다. |
| 3 | `lib/providers/prompt.ts:28`, `:176-177` | 조명 문장과 컬러 OUTPUT 문장이 스타일과 관계없이 고정 문자열이었다. 스타일 지시는 `lib/pose/paint-styles.ts:66`(color_flat) 등 `direction`에만 있었다. |
| 4 | `lib/providers/prompt.ts:182` | 추가 지시를 우선순위 규칙 없이 마지막 줄로 붙였다. |

스타일 24종(현행 17 + 옛 7)을 공통 문장과 대조한 결과, 부딪히는 경우는 다음과 같다.

| 스타일 | 스타일 지시 | 부딪힌 공통 문장 |
| --- | --- | --- |
| `color_flat` | no shading, no gradients | 조명 "Cast shadows accordingly." + OUTPUT "light/shadow shading" |
| `color_simple` | only minimal, sparse shading | OUTPUT "proper … light/shadow shading" |
| `color_basic`, `reference` | 캐릭터 원래 채색·명암 그대로 | OUTPUT이 명암을 강제한다. 원본이 플랫이면 충돌 |
| `mono_*` 5종 | no color | 조명 "light color #…" (사용자가 빛 색을 바꿨을 때만) |
| `line_*` | no shading | 충돌 없음. 선화 분기는 조명을 빼고 OUTPUT도 no shading |

## 해결 방안

`buildPrompt` 시그니처와 이미지 순서(캐릭터 1..N → 포즈 N+1 → 스타일 N+2)는 그대로다. 어댑터와 워커는 바꾸지 않았다.

### 1. 피규어 수와 레퍼런스 수를 분리

- 레퍼런스 번호 `n`은 고유 캐릭터 수로 유지한다. 장면 설명, `multi` 판단, OUTPUT 인원수에는 `figureCount = max(매핑된 피규어 수, n)`를 쓴다.
- 두 체가 같은 `[IMAGE k]`를 가리키는 매핑 줄을 각각 낸다. 같은 캐릭터가 여러 체면 `"A" plays 2 figures in this scene: draw each of them as the same character from [IMAGE 1], each in its own pose and place.`를 추가한다. 다인 장면에는 `Draw exactly N figures — no more, no fewer.`를 붙인다.

### 2. 구도(FRAMING) 지시

- `lib/generation/figures.ts`가 캡처 layout의 `landmarks`를 `PromptFigure.landmarks`로 넘긴다. 월드 좌표로 근사한 대체 layout(옛 요청·캡처 실패)에는 넣지 않는다.
- `lib/providers/figure-layout.ts`의 `describeFigureFraming`은 신체 지점(head·chest·hips·knees·feet)이 0~1 안에 있는지로 다음을 계산한다.
  - 샷: 머리부터 이어서 보이는 마지막 부위가 feet면 `FULL BODY`, knees면 `KNEES-UP`, hips면 `WAIST-UP`, chest면 `CHEST-UP`, head면 `HEAD-ONLY`다. 누운 자세처럼 순서가 맞지 않거나 발 좌표가 없어 판단할 수 없으면 샷 이름 없이 부위 목록만 낸다.
  - 프레임 안/밖 부위, 넘어간 가장자리(left·right·top·bottom), 보이는 부분이 프레임 높이에서 차지하는 비율(10% 단위)도 함께 계산한다.
- 잘린 피규어가 있으면 부정 지시 "zoom out·전신 확장·프레임 밖 부위 그리기 금지"를, 전신 피규어가 있으면 "머리·발 자르기·zoom in 금지"를 넣는다. 공통으로 "같은 위치·크기 유지, 재구도 금지"를 붙인다.
- `landmarks`가 없으면 FRAMING 블록 전체를 생략한다. 옛 요청의 프롬프트는 이 부분에서 바뀌지 않는다.

### 3. 스타일별 명암 정도

`prompt.ts`에 `STYLE_SHADING: Record<PaintStyle, "full" | "minimal" | "none" | "own">` 표를 두었다. 조명 문장의 그림자 요구와 컬러 OUTPUT의 채색 문장을 이 값으로 고른다. `Record`라서 스타일을 추가하면 타입 검사가 이 표를 채우라고 요구한다. 빛 방향은 모든 비선화 스타일에 남긴다. 흑백은 빛 색을 넣지 않는다.

| 정도 | 스타일 | 조명 문장 끝 | OUTPUT |
| --- | --- | --- | --- |
| full | mono 전부, color_cel·webtoon·soft·painting·watercolor·pencil·pixel, 옛 컬러 스타일 | Cast shadows accordingly. | proper interior coloring and light/shadow shading (기존과 같음) |
| minimal | color_simple | Keep shadows minimal and sparse, as the art style asks. | clean interior coloring and only minimal, sparse shading |
| none | color_flat, line 전부 | Show it only through the overall color mood: no shading, no cast shadows, no gradients. | flat, uniform interior colors — no shading, no gradients, no cast shadows |
| own | color_basic, reference | Shade for this light the same way the character reference is shaded. | interior coloring and shading done the way the character reference is drawn |

### 4. 추가 지시 우선순위

추가 지시가 있을 때만 바로 앞에 한 줄을 넣는다: `PRIORITY: the pose, framing and figure-to-character mapping above are fixed by the user's workshop scene. Apply the additional direction below only where it does not change them, unless it explicitly asks to change them.`

### 발췌 비교

**플랫 채색, 1인** (`color_flat`)

수정 전:
```
Lighting: moderate key light coming from the top-left of the frame, light color #ffffff. Cast shadows accordingly.
ART STYLE: flat coloring: every area filled with one uniform color, no shading, no gradients, no highlights beyond the line art.
OUTPUT: a single high-quality, fully colored illustration of the character in the new pose, with proper interior coloring and light/shadow shading. ...
```
수정 후:
```
Lighting: moderate key light coming from the top-left of the frame, light color #ffffff. Show it only through the overall color mood: no shading, no cast shadows, no gradients.
ART STYLE: flat coloring: every area filled with one uniform color, no shading, no gradients, no highlights beyond the line art.
OUTPUT: a single high-quality, fully colored illustration of the character in the new pose, with flat, uniform interior colors — no shading, no gradients, no cast shadows. ...
```

**반신(허리 위) 캡처, 같은 캐릭터 2체** (`color_cel`)

수정 전 (전신 캡처와 같은 글자, 1인 지시):
```
[IMAGE 2] is a POSE REFERENCE — a plain light-gray 3D mannequin. The character's pose comes ONLY from this image, ...
OUTPUT: a single high-quality, fully colored illustration of the character in the new pose, ...
```
수정 후:
```
[IMAGE 2] is a POSE REFERENCE — plain light-gray 3D mannequins showing 2 figures posed together in one scene. ...
Figure-to-character mapping in [IMAGE 2]:
- the mannequin on the LEFT is "A" — draw it as [IMAGE 1].
- the mannequin on the RIGHT is "A" — draw it as [IMAGE 1].
"A" plays 2 figures in this scene: draw each of them as the same character from [IMAGE 1], each in its own pose and place.
... Draw exactly 2 figures — no more, no fewer.
FRAMING — keep the camera distance and crop of [IMAGE 2] exactly:
- the mannequin on the LEFT ("A"): WAIST-UP — inside the frame: head, chest and hips; outside the frame: knees and feet; the body runs past the bottom edge; the visible part spans about 80% of the frame height.
- the mannequin on the RIGHT ("A"): WAIST-UP — ...
Keep every crop as captured: do NOT zoom out, do NOT extend a cropped figure to full body, and do NOT draw body parts that are outside the frame — the frame edge cuts them off.
Keep each figure at the same place and size in the frame; do not re-center or re-compose the shot.
OUTPUT: a single high-quality, fully colored illustration showing all 2 figures together in one scene, each drawn as its mapped character in its mapped pose, ...
```

## 측정 방법과 성과

**방법.** 임시 스크립트로 수정 전 `prompt.ts`(`git show ff266d5:lib/providers/prompt.ts`)와 수정 후 `prompt.ts`를 같은 입력으로 호출했다. 입력 조합은 스타일 24종 × 인원 3종(1체 / 같은 캐릭터 2체 / 다른 캐릭터 2체) × 구도 3종(전신 landmarks / 허리 위 landmarks / 없음)으로 프롬프트 216개다. 모델 호출은 없다. 판정 규칙은 다음과 같다.

- 명암 모순: 스타일 지시에 `no shading`가 있는데 프롬프트에 `Cast shadows accordingly` 또는 `light/shadow shading`이 있는 경우, `minimal … shading` 스타일에 `light/shadow shading`이 있는 경우, 원래 그림체 유지 스타일에 `light/shadow shading`이 있는 경우, 흑백 스타일에 `light color #(흰색 외)`가 있는 경우.
- 반신/전신 구분: 같은 스타일·인원에서 전신과 허리 위 프롬프트가 다른 문자열인지 본다.
- 같은 캐릭터 2체: `2 figures`를 언급하고 1인 문구(`the character in the new pose`)가 없는지 본다.

| 지표 | 수정 전 | 수정 후 |
| --- | --- | --- |
| 명암 모순이 있는 스타일 (빛 색 기본 흰색) | 4종 / 24 (`color_flat`, `color_simple`, `color_basic`, `reference`), 프롬프트 36 / 216 | 0종, 0 / 216 |
| 명암 모순이 있는 스타일 (빛 색 `#ffaa66`) | 9종 / 24 (위 4종 + 흑백 5종), 프롬프트 81 / 216 | 0종, 0 / 216 |
| 반신과 전신 프롬프트가 다른 쌍 | 0 / 72 | 72 / 72 |
| 같은 캐릭터 2체 프롬프트가 2체를 지시 | 0 / 72 | 72 / 72 |

landmarks가 없는 1인 요청에서, 명암 정도가 full인 컬러·선화 스타일의 프롬프트는 수정 전과 글자 단위로 같다(`color_cel`, `line_bold`로 확인). 흑백은 빛 색이 빠지는 한 곳만 다르고, 다른 캐릭터 2인은 인원수 문구 두 곳만 다르다.

같은 판정을 회귀 테스트로 고정했다: `scripts/test-prompt-directives.cjs`(구도 계산, 반신/전신 차이, 같은 캐릭터 2체, `buildPromptFigures`의 landmarks 전달, 전 스타일 명암 모순 0, PRIORITY 줄). 임시 측정 스크립트는 같은 내용을 테스트가 다루므로 레포에 두지 않았다. `npx tsc --noEmit`(`.next/types` 기존 오류 제외), `npm run lint`, `npm test`는 통과했다. 단, 로컬 서버(`localhost:1059`)가 필요한 브라우저 테스트 4개는 서버를 띄우지 않아 연결 거부로 실패했고, 이번 변경과 관계없다.

## 남은 일

- **실제 이미지 비교는 하지 않았다.** 유료 호출이라 사용자 확인이 필요하다. 다음 묶음을 같은 캐릭터로 생성해 `verification/<날짜>-qa-11/`에 보관할 것을 제안한다: 플랫 채색 전·후, 같은 캐릭터 2체, 반신 캡처(줌아웃·전신 확장 여부), 충돌하는 추가 지시("전신으로" 등).
- **landmarks 채우기는 다른 작업**이다. 캡처 시점에 `figureLayoutSchema.landmarks`를 기록해야 FRAMING이 나간다. 그 전까지 운영 요청은 구도 지시 없이 기존과 같다.
- head 지점은 머리 중심이라 "보이는 부분의 세로 비율"은 머리 꼭대기 위 반 머리만큼 작게 잡힌다. 근사치로 두고 "about"으로 표현했다. 정확히 하려면 캡처가 머리 꼭대기 지점도 기록해야 한다.
- 추가 지시 우선순위는 프롬프트 문장 하나로만 처리했다. 실제로 지켜지는지와 "명시적 변경 요청" 판단 기준은 이미지 검증 뒤에 정한다.
- `color_basic`(원래 그림체)의 명암을 "레퍼런스처럼"으로 바꾼 것은 판단이 필요한 결정이다. 원본이 명암 있는 그림이면 결과는 같고, 원본이 플랫이면 이제 명암을 강제하지 않는다.

## 실제 생성 확인 (2026-12-05)

사용자 승인 후 유료 호출 7장으로 전후를 비교했다. 결과와 한계는 [실제 생성 전후 비교](verification/2026-12-05-qa-01-11/README.md)에 있다.
