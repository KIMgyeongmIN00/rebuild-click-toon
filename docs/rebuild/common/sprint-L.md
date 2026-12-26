# 스프린트 L · 코드 정리와 Git 이력 재검토 결과

적은 날: 2026-12-18

[인계 문서의 L 항목](2026-12-17-session-handoff.md#l--코드-정리git-이력-재검토)에 따라 [정리 후보 조사](2026-12-16-cleanup-research.md)의 A1~A5와 B1~B6을 독립적으로 다시 검증했다. 기준은 `7479703`(브랜치 `sprint/cleanup`, 조사 기준 `128dad5`의 바로 다음 커밋)이다.

**결론:** 조사 문서의 SHA·날짜·부모·변경량·호출부 제거 커밋은 모두 실제 이력과 일치한다. A1~A5는 통합 담당 승인에 따라 주석만 고쳤다. B1~B6은 수정·삭제하지 않았다. 조사 문서에 없던 사실 세 가지(아래 "새로 확인한 사실")가 B1·B6 판단에 영향을 준다.

독립 커밋은 `644033d`이다. 푸시, 배포, 운영 조회, 유료 호출, `docs/rebuild/todo.md` 수정은 하지 않았다. `scripts/seed-demo.mjs`는 실행하지 않았다.

## 새로 확인한 사실

적은 날: 2026-12-18

1. **이전 모델 인물에는 관절 슬라이더가 없다.** `a3291ed`가 `BonePanel`을 뺀 뒤 대체 UI를 넣지 않았다. 지금 세부조정 탭은 이전 모델 인물에 "새 모델로 전환" 안내만 보여 준다([adjust-tab.tsx 71~76행](../../../components/pose-editor/workshop/adjust-tab.tsx#L71)). 이전 모델의 축별 제한(`limits.ts`의 `clampRotation`)은 프리셋·저장 포즈를 적용할 때만 걸리고, 캔버스 기즈모 회전은 제한 없이 저장된다. A4 주석이 가리키던 "슬라이더 경로"는 현재 존재하지 않는다.
2. **B1을 지우면 다른 export가 함께 고아가 된다.** `limits.ts`의 `axisLocked`와 `bones.ts`의 `BONE_LABEL`·`GROUPS`·`bonesByGroup`은 `bone-panel.tsx`만 쓴다. B1 삭제를 선택하면 이 네 이름의 처리도 같이 정해야 한다.
3. **B6은 업로드 도구가 아니라 운영 DB를 쓰는 도구다.** `seed-demo.mjs`는 서비스 롤 키로 Supabase Storage에 올리는 것 외에, 사용자 목록을 조회하고 `characters`·`character_assets`·`generations`에 행을 넣으며 `--reset`은 행을 지운다. 인자를 주지 않으면 가장 최근 가입 계정이 대상이 된다. 올린 이미지는 앱이 읽지 않는다(R2 전용). 조사 문서와 [scripts 지침](../../../scripts/AGENTS.md)은 "시연 이미지 업로드"로만 적고 있다.

그 밖에, 과거 생성 이력에서 작업실을 다시 여는 경로는 이전 모델 장면을 열지 않는다(`test-resume-workshop.cjs`의 "the old rig ... do not open"). 이전 모델 인물이 화면에 나타날 수 있는 나머지 경로(브라우저에 저장된 장면, 공유 구도)는 이번에 확인하지 못했다.

## A1~A5 주석 수정 전후

적은 날: 2026-12-18

통합 담당이 2026-12-18에 A1~A5 주석 수정을 승인했다. 다섯 파일에서 주석만 바꿨고(추가 7행, 삭제 8행) 실행 코드와 문자열 상수는 그대로다.

| ID | 파일 | 수정 전 | 수정 후 | 남은 일의 추적 위치 |
| --- | --- | --- | --- | --- |
| A1 | `app/(app)/page.tsx` 20행 | `TODO(seo)`: 랜딩이 열리면 `url`을 `BRAND_URL`로 | 줄 삭제. `url: SITE_URL`은 유지 | [SEO 과제](../features/seo/todo-details.md) 19행 |
| A2 | `lib/seo/site.ts` 2~3행 | `TODO(seo)` 두 줄(`docs/rebuild/todo.md`를 가리킴) | `BRAND_URL`을 아직 쓰지 않는 이유와 SEO 과제 문서 경로. `BRAND_URL` 상수 유지 | 같은 문서 10·19행 |
| A3 | `lib/legal/business.ts` 6행 | `TODO(confirm)`: 상호 정식 명칭 확인 | "확인 중, 확인 전에는 바꾸지 않는다"와 결제 과제 문서 경로. 상호 값 유지 | [결제 과제](../features/payments/todo-details.md) 8행 |
| A4 | `components/pose-editor/scene.tsx` 622행 | 축별 제한은 슬라이더 경로(`BonePanel`)에서만 적용 | 축별 제한(`limits.ts`)은 프리셋·저장 포즈를 적용할 때만 적용. 짐벌락 설명 4행 유지 | 없음(사실 정정) |
| A5 | `lib/jobs/demo.ts` 7~9행 | `results/_demo/*`를 `seed-demo.mjs`가 올린다 | 논리 경로 `results/_demo/*`의 R2 객체와 경로 매핑이 미리 있어야 한다(`scripts/AGENTS.md`), 저장소 어댑터가 매핑으로 읽고 저장한다 | 없음(사실 정정) |

A3은 [법무 지침](../../../lib/legal/AGENTS.md) 11행 "상호 정식 표기는 확인 중(TODO). 임의로 바꾸지 않는다"와 같은 제약을 코드 옆에 남긴 것이다.

**주석만 바뀌었다는 증거**

- 수정 전(`git show HEAD:<파일>`)과 수정 후를 각각 TypeScript `transpileModule`(`removeComments: true`)로 변환해 비교했다. 다섯 파일 모두 출력이 같다.
- `TODO|FIXME|TEMP:` 표식은 `app`·`components`·`lib`·`types`·`scripts`·`proxy.ts`의 TS·TSX·CJS·MJS·JS에서 3건 → 0건이다.
- `git status --short`에 나오는 변경은 위 다섯 파일과 이 문서뿐이다.

## B1~B6 판정

적은 날: 2026-12-18

판정은 검토 의견이다. 삭제·대체는 사용자가 항목별로 선택한 뒤에만 진행한다. 미선택은 보존이다.

| ID | 대상 | 재검증한 이력 | 현재 참조 | 판정 | 근거와 조건 |
| --- | --- | --- | --- | --- | --- |
| B1 | `bone-panel.tsx` 159행 | 도입 `d5412c9` → 마지막 `0fed310`(1행 간격 변경). import는 `020b978`에서 `app/(app)/page.tsx` → `workshop/page.tsx`로 옮겨졌고 `a3291ed`에서 제거 | 코드 0건. 수정 후 A4 주석에서도 이름이 사라짐 | 판단 보류 | 이전 모델 인물의 유일한 슬라이더 UI였다. 이전 모델 인물을 계속 편집하게 둘지(제품 결정)가 먼저다. 삭제 시 "새로 확인한 사실" 2의 네 export도 함께 처리 |
| B2 | `render-mode.tsx` 65행 | `d5412c9` → `0fed310`. `931f6bf`에서 import와 사용 제거 | 코드 0건 | 삭제 가능 | `RenderModeSelector`만 대상. `renderMode` 필드는 시연 큐와 프롬프트가 계속 읽으므로 유지 |
| B3 | `ultimate-duo-presets-panel.tsx` 19행 | `79ff0d9` → `0fed310`. `3b34b50`에서 연결, `931f6bf`에서 제거 | 코드 0건 | 삭제 가능 | 2인 프리셋은 포즈 탭이 담당. 이전 모델용 `DuoPresetsPanel`은 다른 파일이며 지금도 쓰인다 |
| B4 | `ultimate-rig-controls.tsx` 49행 | `ccdaf70` → `2db437d`. `a3291ed`에서 두 export의 import 제거 | 코드 0건 | 삭제 가능 | 관절 카드가 같은 `ULTIMATE_JOINT_LIMITS`로 대체. 검색에 걸리는 `ultimate-rig-controls-map`은 다른 모듈(9곳에서 사용)이므로 건드리지 않는다 |
| B5 | `ultimate-rig-presets.tsx` 19행 | `fb5ddde` → `0fed310`. `3b34b50`에서 연결, `931f6bf`에서 제거 | 코드 0건 | 삭제 가능 | 같은 이름의 `lib/pose/ultimate-rig-presets.ts`는 앱·테스트·스크립트 15곳 이상이 쓰므로 유지 |
| B6 | `scripts/seed-demo.mjs` 147행 | 도입 이후 변경 없음(`d5412c9`). `f1967b8`에서 앱이 R2 전용으로 전환 | `package.json` 스크립트·테스트·CI 0건. 문서 3곳과 자기 사용법 주석 | 판단 보류 | 저장소 밖 수동 실행 여부는 Git으로 알 수 없다. 지금 상태로는 쓰지 말아야 하는 도구다("새로 확인한 사실" 3). 폐기 또는 R2용 대체를 운영자가 정한다 |

"삭제 가능"은 정적 참조·동적 import·테스트·스크립트에서 쓰이지 않는다는 뜻이다. 대체 화면의 동작이 같다는 것은 브라우저에서 확인하지 않았다.

**정적 분석 재현** — `git ls-files` 기준 `app`·`components`·`lib`·`types`·`proxy.ts`의 TS·TSX는 334개다. `app/` 전체와 `proxy.ts`에서 출발해 323개에 도달했고 11개가 남았다. 남은 11개는 B1~B5와 조사 문서의 보존 표 6개로, 조사 문서의 수치와 같다. 동적 import는 `pose-debug-panel`, `photo-pose-flow`, `scene`, `lib/supabase/server`, `@opennextjs/cloudflare` 다섯 곳과 타입 전용 `import()` 한 곳뿐이고 모두 고정 문자열이다. 경로를 조합하는 import는 없다.

**이력 표 대조** — 조사 문서의 "Git 검토용 이력" 19행을 `git show --no-renames --shortstat`으로 다시 뽑았다. 작성일·첫 부모·파일 수·추가/삭제 행이 모두 일치한다. 작성자 이메일은 조회·기록하지 않았다.

**운영 시크릿 이름** — `TRIGGER_SECRET_KEY`·`WORKER_CALLBACK_SECRET`은 추적 파일 중 문서 6개에만 나온다. 코드 참조는 0건이다. 운영 설정에 실제로 남아 있는지는 조회하지 않았다.

## 기존 테스트의 범위와 통과 기준

적은 날: 2026-12-18

| 명령 | 결과 |
| --- | --- |
| `npx tsc --noEmit` | 종료 코드 0 |
| `npm run lint` | 종료 코드 0 |
| 조사 문서의 첫 명령(10개 파일) | 51건 통과, 실패 0 |
| 조사 문서의 둘째 명령(2개 파일) | 11건 통과, 실패 0 |
| 수정한 다섯 파일을 읽는 테스트 11개 파일 | 101건 통과, 실패 0 |
| `npm test` (104개 파일) | 544건 중 543 통과, 실패 0, 건너뜀 1 |

건너뛴 1건은 `test-ultimate-rig.mjs`의 GLB 매핑 테스트로, 모델 파일이 작업 트리에 없으면 건너뛰게 되어 있다. 모든 결과는 A1~A5 주석 수정 후 작업 트리에서 얻었다.

**기존 테스트가 덮는 것**

- 새 리그 1인·2인 프리셋 데이터의 유효성과 관절 제한(`test-ultimate-presets`, `test-ultimate-duo-presets`)
- 스타일·`renderMode` 프롬프트 호환, 저장 포즈 검증(`test-workshop-tabs`, `test-prompt-directives`)
- 과거 생성 행에서 장면 복원, 이전 리그·3인 장면 거부(`test-resume-workshop`)
- 앱 코드의 Supabase Storage 호출 금지(`test-no-supabase-storage`). `scripts/`는 검사 범위 밖이라 `seed-demo.mjs`는 걸리지 않는다

**덮지 않는 것**

- B1~B5 컴포넌트 자체. 이 파일들을 import하거나 본문을 읽는 테스트는 없다. 삭제해도 기존 테스트는 실패하지 않으므로, 테스트 통과가 삭제의 안전을 증명하지 않는다
- 이전 모델 인물의 화면 조작(관절 선택, 기즈모 회전, 프리셋 적용, 새 모델 전환)
- `limits.ts`의 `clampRotation`, `axisLocked`와 `bones.ts`의 그룹 export
- 시연 큐가 `results/_demo/*`를 실제로 읽을 수 있는지

**삭제를 선택했을 때의 통과 기준** — 항목 하나당 변경 하나로 한다.

1. 삭제 전에 대체 경로의 회귀 테스트를 추가하고 통과시킨다. B2는 `renderMode`가 있는 저장 장면의 프롬프트, B3·B5는 포즈 탭의 프리셋 적용, B4는 관절 카드의 제한·초기화가 대상이다.
2. 삭제 후 도달성 스크립트의 미도달 수가 지운 파일 수만큼만 줄어든다.
3. `npx tsc --noEmit`, `npm run lint`, `npm test`가 실패 0이고 건수가 줄지 않는다.
4. [편집기 지침](../../../components/pose-editor/AGENTS.md) 22·23·25행의 파일 목록을 같은 변경에서 고친다.
5. PC 폭과 390px에서 작업실의 세 탭을 조작해 본다.

## 가정과 확인한 동작

적은 날: 2026-12-18

| 구분 | 내용 |
| --- | --- |
| 확인 | 조사 문서의 도입·마지막 변경·호출부 제거 커밋과 통계가 실제 이력과 같다 |
| 확인 | B1~B5는 정적·동적 import, 테스트, 스크립트, `package.json` 어디에서도 참조되지 않는다 |
| 확인 | A1~A5 수정은 주석 제거 후 변환 결과가 수정 전과 같다 |
| 확인 | 이전 모델 인물의 기즈모 회전은 제한 없이 저장되고, 제한은 프리셋·저장 포즈 적용 때만 걸린다(코드 판독) |
| 가정 | 저장소 밖에서 `seed-demo.mjs`를 실행하는 절차가 없다. 운영자에게 확인하지 않았다 |
| 가정 | 운영 R2에 `results/_demo/*` 객체와 매핑이 준비돼 있다. A5 주석은 "준비돼 있어야 한다"는 전제로만 적었고 실제 존재는 조회하지 않았다 |
| 가정 | 이전 모델 인물이 들어 있는 저장 장면·공유 구도가 운영에 남아 있을 수 있다. 건수는 조회하지 않았다 |
| 미검증 | 브라우저 조작 검수(PC·390px). 주석만 바꿨으므로 이번에는 하지 않았다 |
| 미검증 | 초기 기준 `d5412c9` 이전의 원본 이력. 이 저장소에는 없다 |

## 사람이 검토할 순서

적은 날: 2026-12-18

1. A1~A5 주석 문구를 읽는다. `git diff -- 'app/(app)/page.tsx' lib/seo/site.ts lib/legal/business.ts components/pose-editor/scene.tsx lib/jobs/demo.ts`
2. **B1:** 이전 모델 인물을 계속 편집하게 둘지 정한다. 둔다면 슬라이더를 되살릴지, 전환 안내만 둘지 고른다. 두지 않는다면 B1과 고아 export 네 개를 함께 지운다.
3. **B2~B5:** 파일별로 유지·삭제를 고른다. 호출부가 빠진 맥락은 `git show 931f6bf -- 'app/(app)/page.tsx'`와 `git show a3291ed -- 'app/(app)/workshop/page.tsx'`로 볼 수 있다.
4. **B6:** 시연 데이터를 넣는 수동 절차가 지금도 있는지 운영자에게 확인하고 폐기 또는 R2용 대체를 고른다. 결정 전까지 실행하지 않는다.
5. 운영 Worker에 `TRIGGER_SECRET_KEY`·`WORKER_CALLBACK_SECRET`이 남아 있는지 확인한다. 값은 출력하지 않고 이름의 존재만 본다.
6. 선택 결과와 결정일을 조사 문서의 검토란에 적는다.

## 통합 담당에게 넘기는 문서 수정안

적은 날: 2026-12-18

공용 문서는 직접 고치지 않았다. 아래 문구를 반영하면 된다.

- [공통 문서 목록](README.md) 표 맨 위에 추가: `| [스프린트 L 코드 정리·Git 이력 재검토 결과](sprint-L.md) | A1~A5 주석 수정 완료 · B1~B6 사용자 선택 대기 |`
- [공통 과제](todo-details.md#코드-내부-주석-정리)의 "할 일 주석" 항목은 완료로 표시할 수 있다(표식 0건). "낡은 주석" 항목은 A4·A5 두 건만 처리했으므로 열어 둔다.
- [scripts 지침](../../../scripts/AGENTS.md) 26행 `seed-demo.mjs` 설명에 추가: "사용자 목록을 조회하고 `characters`·`character_assets`·`generations`에 쓰며 `--reset`은 삭제한다. 대상을 지정하지 않으면 가장 최근 가입 계정에 적용된다."
- [편집기 지침](../../../components/pose-editor/AGENTS.md) 22·23·25행은 B2~B5를 현행 파일처럼 나열한다. 삭제를 선택하면 같은 변경에서 지우고, 유지하면 "작업실에서 쓰지 않음"을 덧붙인다.

## 복구 방법

적은 날: 2026-12-18

정리 변경은 `644033d`에 보존했다. 복구 시 해당 커밋에서 주석을 수정한 다섯 파일의 차이만 역적용하고 이후 변경과 충돌하는지 검토한다.

## 통합 검수에서 추가한 보존 후보 B7

`lib/quota.ts`의 `PRICE_NOTE`는 앱·컴포넌트·라이브러리에서 선언 외 참조가 없다. 최초 `d78d406`(부모 `057a615`, 2026-11-28, Free plan in generations, credits for passes only: pose 20, concept art 10, 해당 파일 +19/−5)에서 도입했다. `eca8df5`(부모 `7479703`, 2026-12-18, Honor purchase terms across plan changes and repeated callbacks, +5/−1)에서 동적 함수로 분리했다. 삭제 지시가 없어 남겼다. 외부 소비자가 고정 단가 상수를 가져오는지 확인한 뒤 삭제 여부를 판단한다.

## 현재 코드로 다시 확인한 결과

적은 날: 2026-12-26

기준은 `4fd14bf`다. 아래 의견은 삭제 전에 적었고, 실제 처리는 [삭제 결과](#삭제-결과와-전후-비교)에 있다. TS·TSX 355개 중 344개에 도달했고, 남은 11개는 12월 18일과 같은 파일이다. B1~B7의 참조도 그대로 0건이다.

**B1의 보류 이유가 풀렸다.** 이전 모델 인물은 지금도 두 경로로 작업실에 들어올 수 있다. 공개된 옛 작품을 '이 구도로 만들기'로 열 때와, 이전 모델 인물이 담긴 저장 자세를 적용할 때다. 브라우저의 마지막 장면과 '작업실에서 이어하기'는 이전 모델을 걸러 낸다. 그래도 화면은 이미 `BonePanel` 대신 '새 모델로 전환' 안내를 보여 주므로, B1을 지워도 지금 동작은 바뀌지 않는다. 이전 모델을 그리는 `figure-mannequin.tsx`·`bones.ts`·`limits.ts`의 나머지는 계속 필요하다. 운영에 이런 작품과 자세가 몇 건인지는 조회하지 않았다.

| ID | 대상 | 의견 | 조건 |
| --- | --- | --- | --- |
| B1 | `bone-panel.tsx` 159행 | 삭제 | `axisLocked`, `BONE_LABEL`, `GROUPS`, `bonesByGroup`은 삭제 뒤 참조가 0건인 것만 함께 지운다 |
| B2~B5 | 쓰지 않는 작업실 UI 4개, 152행 | 삭제 | 데이터 모듈 `lib/pose/ultimate-rig-presets.ts`와 `renderMode` 필드는 유지 |
| B6 | `scripts/seed-demo.mjs` | 삭제 | 대상을 생략하면 가장 최근 가입 계정에 쓰고, 올린 이미지는 앱이 읽지 못한다. 저장소 밖에서 쓰는지는 운영자만 안다 |
| B7 | `lib/quota.ts`의 `PRICE_NOTE` | 삭제 | 생성 비용 20·10을 따로 적은 값이다. `priceNote()`는 유지 |

### 새로 찾은 후보

| ID | 대상 | 이력 | 의견 |
| --- | --- | --- | --- |
| C1 | 어디에서도 쓰지 않는 export 11개: `ALL_BONES`, `BONE_JOINT`, `getLocalCharacter`, `isLocalId`, `interactionMetrics`, `clearPose`, `bufferToDataUrl`(이상 `d5412c9`), `taperPath`, `THIN_WIDTH`(`56d8b9d` 도입, `e7df3a8`에서 호출 제거), `LIMB_EFFECTORS`(`4ee9cb9`), `walletQuery`(`c5b8851` 도입, `5f043f8`에서 호출 제거) | 앱·스크립트·테스트 참조 0건 | 삭제. `/api/wallet`은 외부 호출 여부를 모르므로 유지 |
| C2 | `RESULT_THUMB_SIZE`(`361e9e7`), `AVATAR_SIZE`(`242beb5`) | 참조 0건. 480은 화면 쪽 `result-thumb.tsx`에 따로 적혀 있다 | 지금 지우지 않는다. 화면과 서버가 이 상수를 함께 읽게 할지는 값 중앙화 작업에서 정한다 |
| C3 | DB 함수 `creator_works`(0012) | 앱은 `creator_works_page_v2`(0014)를 쓴다 | 유지. 지우려면 운영 DB 변경이 필요하고 옛 배포본이 부를 수 있다 |
| C4 | [쓰지 않는 DB 변수 7개](test-conditions.md#저장하지만-판단에-쓰지-않는-변수) | `wallets.free_balance` 등 | 유지. 저장된 데이터의 열은 지우지 않는 규칙을 따른다 |

감사·집계용 DB 함수(`generation_refund_audit`, `generation_delivery_audit`, `*_job_summary`)와 `purge_withdrawn_account`, `revoke_admin_plan`은 사람이 직접 실행하는 도구라 후보가 아니다. 테스트만 쓰는 export와 [보존 항목](2026-12-16-cleanup-research.md#앱에서-직접-참조하지-않아도-보존할-항목) 6개도 유지한다.

## 삭제 결과와 전후 비교

적은 날: 2026-12-26

사용자가 B1~B7과 C1~C4 삭제를 승인했다.

| ID | 결과 |
| --- | --- |
| B1~B5 | 파일 5개와 함께 고아가 된 `axisLocked`, `BONE_LABEL`, `GROUPS`, `bonesByGroup` 삭제 |
| B6·B7·C1·C2 | 전부 삭제 |
| C3 | `creator_works` 삭제를 [0029](../../../supabase/bootstrap/0029_drop_unused_columns.sql)에 작성. **운영 미적용** |
| C4 | 열 7개 중 5개 삭제를 0029와 [0030](../../../supabase/bootstrap/0030_drop_index_source_revision.sql)에 작성. **운영 미적용** |

**`image_object_map`의 두 열은 지우지 않았다.** C4에서 읽는 곳이 없다고 적은 것이 틀렸다. `source_version`은 이미지 색인·이전 스크립트가 읽고, `verified_at`은 확인된 이미지에 반드시 있어야 하는 값으로 제약에 걸려 있다.

`/api/wallet`은 이제 화면에서 부르는 곳이 없지만 외부 호출 여부를 몰라 남겼다. 스키마를 추가만 한다는 [루트 규칙](../../../AGENTS.md) 9번의 예외는 0029·0030에만 해당한다.

### 전후 비교

삭제 전(`4fd14bf`)과 삭제 후를 각각 격리된 곳에서 실행했다. **서비스 동작이 달라진 곳은 찾지 못했다.**

| 비교 | 방법 | 결과 |
| --- | --- | --- |
| DB | 0001~0028과 0001~0030에 같은 행동 70개 실행: 접수, 중복 요청, 실패 반환, 다시 만들기, 무료 소진과 회복, 결제·취소, 배달 실패, 색인, 탈퇴, 파기 | 결과와 34개 테이블의 남은 데이터가 같음. 열 5개와 함수 1개만 없어짐. 권한 변화 없음 |
| 화면 | 운영 빌드 두 개에 같은 조작. 1280·390px, 회원·비회원, 주요 화면과 작업실 조작, 이전 모델 인물이 든 옛 작품 | 86장 모두 픽셀까지 같음. 저장된 자세와 API 요청도 같음 |
| API | 회원·비회원으로 15개 주소씩 호출 | 상태 코드와 본문이 같음 |
| 빌드 | 경로와 브라우저용 파일 대조 | 경로 같음. 파일 55개 중 5개가 바뀌었고 382바이트 감소. 확인한 차이는 삭제한 코드와 `bone-panel.tsx`만 쓰던 CSS 한 줄 |
| 테스트 | 브라우저 테스트를 포함한 전체 822건 | 791 통과, 실패 0, 제외 31. 삭제 전과 같음 |

HTML에서는 React가 붙이는 임시 번호만 2건 달랐다. 삭제 전 앱을 두 번 실행해도 생기는 차이다. DB 비교에서는 벡터 형식을 숫자 배열로 바꿔 실행했다.

확인하지 않은 것: 운영 데이터, 실제 Cloudflare Worker, 실제 결제·이미지 생성, 저장소 밖에서 `seed-demo.mjs`나 지운 열을 쓰는 곳.
