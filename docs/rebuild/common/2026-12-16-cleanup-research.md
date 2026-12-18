# 코드 정리 후보와 변경 이력

적은 날: 2026-12-16

기준은 `128dad55ed6004416366d9a4ef3a70749e7d3fec`다. [정리 요청](todo-details.md#코드-내부-주석-정리)은 할 일과 낡은 주석에 관한 것이다. 이번 조사에서는 실행 코드와 운영 설정을 바꾸지 않았다. **별도 삭제 지시가 없는 후보는 아래 Git 이력을 보고 사용자가 선택할 때까지 보존한다.**

## 명시된 정리 범위

적은 날: 2026-12-16

| ID | 검토 위치 | 주석 도입 → 파일 마지막 변경 | 정리 범위와 보존할 동작 |
| --- | --- | --- | --- |
| A1 | [홈 20행](<../../../app/(app)/page.tsx#L20>) | `9741d6f` → `59740a8` | 브랜드 랜딩 이후 주소 교체는 [SEO 과제](../features/seo/todo-details.md#seoaeo)에 남아 있다. TODO 한 줄만 정리하고 실제 구조화 데이터 URL은 유지한다. |
| A2 | [사이트 설정 2~3행](../../../lib/seo/site.ts#L2) | `9741d6f` → `993ad2d` | A1과 동일한 과제다. 두 줄만 정리한다. `BRAND_URL`은 미래 사용 계획이 있으므로 별도 보존한다. |
| A3 | [사업자 설정 6행](../../../lib/legal/business.ts#L6) | `ce16494` → `36b0b49` | [상호 확인](../features/payments/todo-details.md#payapp-결제)은 미결이다. TODO 주석만 정리하고 확인 전 상호는 유지한다. |
| A4 | [장면 622행](../../../components/pose-editor/scene.tsx#L622) | `d5412c9` → `7f9cf9b` | 아래 B1의 호출이 사라졌다. 실제 관절 제한 적용 경로를 확인하고 낡은 구성요소 이름만 정정한다. 회전 제약과 그 이유는 보존한다. |
| A5 | [시연 큐 7~9행](../../../lib/jobs/demo.ts#L7) | `d5412c9` → `8b21cd4` | 8행이 옛 스크립트를 업로드 수단으로 안내한다. [현행 지침](../../../scripts/AGENTS.md)과 맞게 R2·매핑 사전 준비와 논리 경로 설명을 남긴다. |

A1~A3이 `app`, `components`, `lib`, `types`, `scripts`의 TS·TSX·CJS·MJS에서 찾은 `TODO|FIXME|TEMP:` 표식 3개다. A4~A5는 참조 조사에서 추가로 찾은 낡은 설명이다. 두 경우 모두 코드·문자열 상수 변경 없이 처리하고, 남은 작업이 상세 문서에서 계속 추적되는지 확인한다.

[운영 항목](todo-details.md#운영)의 `TRIGGER_SECRET_KEY`·`WORKER_CALLBACK_SECRET` 정리는 별도다. 두 이름은 초기 기준 `d5412c9`에서 확인되며 관련 마지막 코드 변경은 각각 `c780b74`, `da860b7`이다. 현재 Git 추적 TS·TSX·JS·CJS·MJS 참조는 0건이다. 외부 작업 소비자와 운영 설정의 실제 존재 여부는 조회하지 않았다. 운영 변경 전에 별도 확인한다.

## 삭제 지시가 없는 검토 후보

적은 날: 2026-12-16

**B1~B5는 옛 작업실 UI 5개 파일, 총 311행이다.** Git 이력에서 직접 import가 제거된 지점을 확인했다. 파일의 마지막 수정은 호출처가 사라진 뒤의 포맷 변경일 수도 있다. 사용 여부는 호출부 변경과 함께 판단한다.

| ID | 대상 | 파일 도입 → 마지막 변경 | 호출부 제거 | 보존 경계·확인 조건 |
| --- | --- | --- | --- | --- |
| B1 | [bone-panel.tsx](../../../components/pose-editor/bone-panel.tsx) 159행 | `d5412c9` → `0fed310` | `a3291ed` | `BonePanel` 외부 언급은 A4 주석이다. 이전 형식 장면의 관절 선택·회전·복원을 먼저 재현한다. |
| B2 | [render-mode.tsx](../../../components/pose-editor/render-mode.tsx) 65행 | `d5412c9` → `0fed310` | `931f6bf` | `RenderModeSelector`만 후보로 둔다. `renderMode` 필드와 [스타일 호환 변환](../../../lib/pose/paint-styles.ts)은 계속 사용한다. |
| B3 | [ultimate-duo-presets-panel.tsx](../../../components/pose-editor/ultimate-duo-presets-panel.tsx) 19행 | `79ff0d9` → `0fed310` | `931f6bf` | 2인 프리셋 적용과 기존 인물 교체를 [현재 포즈 탭](../../../components/pose-editor/workshop/pose-tab.tsx)에서 확인한다. |
| B4 | [ultimate-rig-controls.tsx](../../../components/pose-editor/ultimate-rig-controls.tsx) 49행 | `ccdaf70` → `2db437d` | `a3291ed` | `UltimateRigControls`와 `UltimatePoseControls` 두 export가 대상이다. [관절 카드](../../../components/pose-editor/workshop/joint-card.tsx)·새 리그 작업실의 초기화·회전·실행 취소를 검증한다. |
| B5 | [ultimate-rig-presets.tsx](../../../components/pose-editor/ultimate-rig-presets.tsx) 19행 | `fb5ddde` → `0fed310` | `931f6bf` | 1인 자세 선택·적용을 확인한다. [같은 이름의 데이터 모듈](../../../lib/pose/ultimate-rig-presets.ts)과 기존 프리셋 ID는 유지한다. |
| B6 | [seed-demo.mjs](../../../scripts/seed-demo.mjs) | `d5412c9` → `d5412c9` | R2 전용 전환 `f1967b8` | 수동 실행 도구다. 앱에서 참조되지 않아도 외부 운영 절차에서 직접 부를 수 있다. 운영자 검토 후 보관·폐기·R2용 대체 여부를 결정한다. 실행하지 않았다. |

**검토란** — 각 ID에 대해 유지·삭제·대체 중 하나를 선택하고 판단 근거와 결정일을 남긴다. 미기입은 보존이다. B1~B5는 파일별로 선택하고 B6은 수동 실행처까지 확인한 후 결정한다. 미참조 파일의 행 수만으로 번들 감소나 성능 개선을 주장하지 않는다.

## 앱에서 직접 참조하지 않아도 보존할 항목

적은 날: 2026-12-16

| 대상 | 도입 → 파일 마지막 변경 | 보존 근거 |
| --- | --- | --- |
| [Card](../../../components/ui/card.tsx) | `d5412c9` → `0fed310` | [디자인 시스템 전환](../features/design-system/README.md#개편-동기화)의 공통 UI다. 실제 화면의 별도 카드 구현을 먼저 비교한다. |
| [랜드마크 후보](../../../lib/pose/landmark-candidate-adapter.ts), [접촉 기하](../../../lib/pose/rig-contact-geometry.ts), [IK 계산](../../../lib/pose/two-bone-ik.ts) | 각각 `d5412c9` → `d5412c9` | 각 모듈 전용 테스트가 존재한다. 검증 기준으로 필요한지와 현행 계산 경로와의 차이를 확인한 뒤 유지 위치를 정한다. |
| [MediaPipe 변환](../../../lib/pose/mediapipe-ultimate-pose.ts), [사진 추정 가이드](../../../lib/pose/reference-pose-guide.ts) | 각각 `ab0de63` → `ab0de63` | 변환 및 가이드 테스트가 현재 읽는다. 사진 포즈 품질 비교에 필요한지 확인한다. |
| [R2 이전 도구](../../../scripts/copy-image-storage-r2.mjs) | `8b21cd4` → `f1967b8` | 일회성 이전 증거와 테스트가 연결된다. 재실행하지 않는다. |

## 검증 방법과 정리 순서

적은 날: 2026-12-16

1. `git ls-files` 기준 `app`, `components`, `lib`, `types`, `proxy.ts`의 TS·TSX 334개를 검사했다. 설치된 TypeScript의 `preProcessFile(source, true, true)`로 상대 경로와 `@/`를 해석하고 `.ts`, `.tsx`, `index.ts`, `index.tsx`를 연결했다. `app/` 전체와 `proxy.ts`를 시작점으로 323개에 도달했고 11개는 진입 간선이 없었다. B1~B5와 위 보존 표의 TS·TSX 6개다. 수동 운영 스크립트는 이 통계와 분리했다.
2. 후보별 파일명과 export 이름을 별도 검색해 테스트·문자열·주석을 구분했다. `git log -S'BonePanel' -- app components`처럼 호출 이름의 증감을 찾고 해당 커밋 diff에서 import 제거를 확인했다. 동적 경로 조합, 저장소 밖 호출, 수동 작업은 정적 분석만으로 판정하지 않는다.
3. 현재 기준으로 아래 첫 명령 51건과 두 번째 명령 11건이 모두 통과했다. 이 결과는 정리 전 기준이다. B1~B5를 제거하기 전 개별 과거 장면 입력과 렌더 모드 변환, 프리셋·관절 조작의 누락된 회귀 테스트부터 추가한다.
4. A 항목과 사용자가 승인한 B 항목을 각각 나눠 수정한다. [편집기 지침](../../../components/pose-editor/AGENTS.md)의 파일 목록과 주석도 같은 변경에서 갱신한다. 타입 검사, 린트, 전체 테스트와 PC·390px 작업실 조작 검수를 반복한다. 원본 장면 복원이나 UI 동작이 달라지면 그 항목의 변경만 되돌린다.

```sh
node --test --test-concurrency=1 scripts/test-{workshop-tabs,ultimate-presets,resume-workshop,seo-sitemap-feed,payapp,landmark-candidate,mediapipe-ultimate-pose,reference-pose-guide,rig-contact-geometry,two-bone-ik}.cjs
node --test --test-concurrency=1 scripts/test-no-supabase-storage.cjs scripts/test-r2-copy.mjs
```

## Git 검토용 이력

적은 날: 2026-12-16

날짜는 작성일, 부모는 첫 부모다. 변경 규모는 `git show --no-renames --shortstat` 기준 커밋 전체 파일 수와 추가·삭제 행 수다. 도입 시점은 `git log --follow`의 가장 이른 기록이며, 초기 기준 이전 원본 이력은 이 저장소에서 확인할 수 없다. 주석은 `git blame`도 대조했다. 해당 파일의 실제 변경분은 `git show <SHA> -- <경로>`로 검토할 수 있다.

| SHA | 작성일 | 부모 | 파일 수 · 추가/삭제 | 커밋 제목 |
| --- | --- | --- | ---: | --- |
| `d5412c9` | 2026-11-08 | 없음 | 609 · +80814/−0 | Preserve the rebuild as an independent project baseline |
| `79ff0d9` | 2026-11-09 | fb5ddde | 3 · +86/−0 | Keep two-person compositions available for the new rig |
| `ccdaf70` | 2026-11-09 | 559ba68 | 1 · +48/−0 | Provide precise controls for the new rig |
| `fb5ddde` | 2026-11-09 | ae66499 | 3 · +142/−0 | Give the new rig its own fixed pose library |
| `2db437d` | 2026-11-10 | 191429e | 25 · +361/−172 | Make the new rig workspace easier to navigate |
| `ab0de63` | 2026-11-15 | 70f83ef | 16 · +968/−4 | Apply the pose of a reference image to the selected figure as a preview |
| `931f6bf` | 2026-11-21 | 7e0334e | 16 · +904/−148 | Reorganize the pose workroom into character, pose and adjust tabs |
| `a3291ed` | 2026-11-23 | cec531c | 3 · +34/−99 | W13: adjust tab with a figure picker; no sub-tabs or whole-pose section |
| `c780b74` | 2026-11-23 | 952182c | 6 · +21/−48 | Send generation jobs to QStash only |
| `da860b7` | 2026-11-23 | 4a1a588 | 6 · +29/−223 | Remove the Trigger worker callback and HMAC reaper entry |
| `9741d6f` | 2026-11-27 | 5f043f8 | 28 · +440/−85 | Add SEO and AEO basics: page metadata, sitemap, robots, OG image, FAQ and JSON-LD |
| `ce16494` | 2026-11-27 | 46c348a | 11 · +379/−158 | Policies for paid launch: privacy policy, terms and refund policy rewritten; full business details |
| `59740a8` | 2026-11-30 | 62f24b7 | 8 · +129/−13 | Mark plans in stock, date the sitemap and 404 unpublished feed links |
| `0fed310` | 2026-12-02 | 2f46bd7 | 47 · +153/−152 | Keep padding, margin and gap on a 4px grid, and size nested radii |
| `993ad2d` | 2026-12-02 | 0fed310 | 7 · +146/−94 | Rename the TODO file and keep dates out of its headings |
| `8b21cd4` | 2026-12-07 | e725879 | 72 · +3083/−251 | Enable verified storage migration and visual retrieval |
| `f1967b8` | 2026-12-07 | 916e48f | 28 · +527/−291 | Remove Supabase Storage from the app and serve every image from R2 |
| `7f9cf9b` | 2026-12-09 | 4ee9cb9 | 5 · +59/−32 | Make one drag one undo step and keep 80 steps |
| `36b0b49` | 2026-12-10 | 23aa7e9 | 4 · +4/−3 | Say once in the terms that in-service work is reused only inside the service |
