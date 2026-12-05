# QA-12 작업실에서 이어하기

2026-12-05 · 브랜치 `feat/qa-12-resume-workshop` · 관련: [QA 백로그](../../common/2026-12-05-ai-qa-backlog.md) QA-12, [QA-01 카메라 스냅샷](2026-12-05-qa-01-camera-snapshot.md), [QA-03 카메라 복원](../feed/2026-12-05-qa-03-feed-camera-restore.md), [QA-04 공통 확인 창](2026-12-05-qa-04-app-confirm-dialog.md)

## 문제

내 작품에서 결과를 보고 "이 장면을 조금만 고쳐서 다시 만들고 싶다"고 해도 방법이 없었다. 작업실에서 피규어 자세, 위치, 카메라, 비율, 렌즈, 스타일, 조명, 추가 지시를 처음부터 다시 맞춰야 했다. 창작마당의 '이 구도로 만들기'(`?from=`)는 공개 결과만 열 수 있고 캐릭터 배정을 비운다. 내 비공개 작품에는 쓸 수 없다.

## 원인 분석

| 원인 | 근거 |
| --- | --- |
| 생성 입력은 이미 저장돼 있다. `generations.pose`에 장면 전체(`PoseState`: 피규어·카메라·조명·렌즈·비율·스타일·배경), `generations.extra_prompt`에 추가 지시가 있다. 이를 다시 읽는 경로가 없었을 뿐이다. | `app/api/generate/route.ts` 123–133행 `enqueue_metered_generation(p_pose, p_extra_prompt, …)`, `supabase/bootstrap/0001_rebuild_beta.sql` `generations` 표 |
| 기존 `GET /api/generations/[id]`는 행 전체(`select("*")`)와 재시도 정보를 돌려준다. 작업실 장면에 필요한 것보다 많고, 삭제된 캐릭터 처리도 하지 않는다. | `app/api/generations/[id]/route.ts` |
| 품질 재시도 행은 원본의 `pose`, `extra_prompt`, `figure_layout`을 그대로 복사한다. 재시도 결과의 입력 장면은 원본과 같다. | `supabase/bootstrap/0002_generation_rate_retry.sql` `enqueue_quality_retry`의 `insert … values (… v_source.pose, … v_source.extra_prompt, …)` |
| QA-01 이전 기록의 `pose.camera`는 실제로 본 구도가 아니라 거의 항상 `DEFAULT_POSE.camera`다. | QA-01 문서 원인 분석 |
| 늦게 불러온 카메라는 `pose.camera`가 아니라 `cameraAccess.restore`로 적용해야 한다. | QA-03 문서 원인 분석 |

## 해결 방안

### 1. 서버: 읽기 전용 장면 라우트 `GET /api/generations/[id]/scene`

- `getSessionUser()` → 없으면 401. id가 UUID가 아니면 404.
- `generations`에서 `id`와 `owner = user.id`를 함께 걸어 `id, owner, kind, status, pose, extra_prompt`만 읽는다. 행이 없거나 남의 것이거나 `status`가 `done`이 아니면 404. 남의 기록이 있는지 드러내지 않는다.
- 장면에 나오는 캐릭터 id를 모아 `characters`에서 `owner = user.id`이고 `deleted_at is null`인 것만 찾는다. 찾지 못한 캐릭터의 피규어는 `characterId: null`로 돌려준다. 다른 사용자의 캐릭터는 절대 배정되지 않는다.
- 쓰기는 없다. insert·update·delete·rpc를 부르지 않으므로 생성, 재시도, 차감, 작업 등록이 일어나지 않는다. 저장된 행도 바뀌지 않는다.
- 응답: `{ scene: { pose, extraPrompt, camera, unassigned } }`. 열 수 없는 기록은 409와 코드 `SCENE_UNAVAILABLE`(컨셉아트, 깨진 pose) 또는 `SCENE_UNSUPPORTED`(옛 리그 `skinned-v2/v3`, 피규어 3명)로 답한다.

### 2. 순수 함수 `lib/pose/resume-scene.ts`

- `resumeSnapshot(row, liveCharacterIds)`: 저장 행을 작업실 장면으로 바꾼다.
  - `poseStateSchema.safeParse`로 읽는다. `parsePoseState`는 실패하면 `DEFAULT_POSE`를 돌려주는데, 그것은 작품의 장면이 아니므로 실패로 처리한다. 옛 필드가 빠진 행(`style`·`background`·`camera` 없음)은 스키마 기본값으로 읽힌다.
  - 작업실은 새 리그(`ultimateRigPose`)만 편집하고(`lib/pose/storage.ts`의 `loadPose`와 같은 기준), 인물은 2명까지다. 이를 벗어나면 `SCENE_UNSUPPORTED`.
  - `mannequinColors`는 그 요청의 렌더 표시라 빼고, 다음 생성 때 다시 정한다.
  - 카메라는 QA-03의 `feedResultCamera`로 정한다. 유효하면 저장 값을 쓰고, 없거나 깨졌으면 기본 구도를 쓴다. QA-01 이전 기록은 기본값을 담고 있으므로 기본 구도로 열린다.
- `resumedPose(current, snapshot)`: 작업실의 다음 장면. `pose.camera`는 지금 값을 유지한다. 카메라는 `restore`로만 적용한다. `pose.camera`를 바꾸면 OrbitControls의 `target`만 움직이고, 실행 취소 때도 시선점만 돌아가기 때문이다(QA-03). 반환값은 복사본이라 이후 편집이 응답 객체나 저장 행에 닿지 않는다.
- `isSceneEdited(pose, extraPrompt)`: 지금 장면을 바꾸기 전에 물을지 정한다. 작업실은 마지막 장면을 localStorage에 보관한다(`lib/pose/storage.ts`). 그래서 기본 장면(`DEFAULT_POSE`)과 다르거나 추가 지시가 입력돼 있으면 편집한 것으로 본다. 비교에서는 자동 배정되는 캐릭터, 라이브 카메라와 다른 `pose.camera`, `mannequinColors`를 뺀다.
- `resumeErrorMessage`: 실패 토스트 문구. 코드는 이 기능에서만 쓰므로 `lib/ui/friendly-error.ts` 대신 여기 두었다.

### 3. 화면

- 내 작품 상세(`app/(app)/gallery/page.tsx`): "작업실에서 이어하기" 링크를 주요 버튼으로 두고, "원본 내려받기"는 보조 버튼으로 옆에 둔다. 링크는 `/workshop?resume=<id>`다.
- 작업실(`app/(app)/workshop/page.tsx`)
  - 마운트 효과에서 `resume`을 읽고 곧바로 `router.replace("/workshop")`로 파라미터를 지운다. 새로고침해도 다시 묻거나 덮어쓰지 않는다. Strict Mode에서 효과가 두 번 돌아도 같은 id는 한 번만 연다.
  - `openResume`: 라우트를 부른다. 실패하면 토스트만 띄우고 장면은 그대로 둔다. 지금 장면이 편집된 상태면 `useConfirm()`으로 "지금 장면을 이 작품의 장면으로 바꿀까요?"를 묻는다. 버튼은 "지금 장면 유지"/"장면 바꾸기"이고 처음 포커스는 유지 쪽이다. 유지하면 아무것도 바꾸지 않는다.
  - 적용: `setPose(resumedPose(…))`로 바꾼다. `history.rebase`를 쓰지 않으므로 실행 취소 기록에 한 단계로 남고, 실행 취소하면 이전 장면이 돌아온다. 카메라는 `cameraQueue.restore`, 추가 지시는 `setExtraPrompt`로 넣고, 첫 피규어를 선택한다.
  - 삭제된 캐릭터가 있으면 캐릭터 탭을 열고 "삭제된 캐릭터가 있어서 그 자리는 비워 두었어요. 캐릭터를 다시 골라 주세요." 경고 토스트를 띄운다. 첫 캐릭터 자동 배정(`seedFirstCharacter`)이 비운 자리를 다시 채우지 않게 막는다.
  - `resume`이 있으면 사진 시작 팝업을 띄우지 않는다(`arrivedWithComposition`).

### 4. 범위 결정: 품질 재시도

재시도 결과에서도 버튼을 보여 주고 연다. `enqueue_quality_retry`가 원본의 `pose`·`extra_prompt`를 그대로 복사하므로, 재시도 행의 장면은 원본(root)의 장면과 같다. 원본 행을 따로 찾지 않아서 원본을 지운 뒤에도 재시도 결과에서 열 수 있다. 열기는 재시도를 만들거나 재시도 횟수를 쓰지 않는다.

## 측정 방법과 성과

| 항목 | 방법 | 결과 |
| --- | --- | --- |
| 장면 매핑 | `node --test scripts/test-resume-workshop.cjs`: 2인 장면의 자세·위치·회전·크기·비율·렌즈·스타일·렌더 모드·배경·조명·추가 지시·카메라, 삭제된 캐릭터, 옛 행(카메라·스타일·배경 없음, QA-01 이전 기본 카메라), 컨셉아트·깨진 pose·옛 리그·3인, 재시도 = 원본, 저장 행 불변(deep freeze 후 비교), `pose.camera` 유지, 편집 여부 | 8/8 통과 |
| 라우트 | 같은 파일. 메모리 DB가 모든 쓰기를 기록한다. 본인 200, 남의 기록 404, 비로그인 401, 잘못된 id·미완료 404, 컨셉아트 409 `SCENE_UNAVAILABLE`, 다른 사용자의 같은 id 캐릭터는 살아 있는 것으로 치지 않음, 재시도 응답 = 원본 응답 | 4/4 통과, 쓰기 0건 |
| 타입·린트·전체 테스트 | `npx tsc --noEmit`(`.next/` 제외), `npm run lint`, `npm test` | 오류 없음, 281/281 통과 |
| 브라우저 | `next dev --webpack -p 1067`. 커밋하지 않은 임시 페이지에서 내 작품 화면을 렌더하고, `fetch`를 가로채 목록과 장면 응답을 흉내 냈다. 장면 응답은 실제 `resumeSnapshot`으로 만들었다. 확인 후 임시 페이지는 지웠다. | 아래 |

브라우저에서 확인한 것(PC 폭 1200px):

- 상세에 "작업실에서 이어하기"(주요)와 "원본 내려받기"(보조)가 나란히 보인다.
- 기본 장면에서 열면 묻지 않고 바로 적용된다. 2인, 9:16, 스케치, 왜곡, 저장 카메라(FOV 35의 가까운 구도)가 그대로 나왔고 주소는 `/workshop`으로 정리됐다. 네트워크 기록에 `/api/generate`나 재시도 요청은 없었다.
- 실행 취소 한 번으로 이전 장면(기본 1인, 3:4)으로 돌아갔다. 카메라는 돌아가지 않는다(아래 남은 일).
- 편집한 장면이 있는 상태에서 열면 확인 창이 뜬다. "장면 바꾸기"를 누르면 적용되고 삭제된 캐릭터 경고 토스트가 나온다.
- 좁은 폭에서는 창 최소 폭 때문에 약 500px까지만 확인했다. 버튼 두 개가 한 줄에 들어간다. 390px는 직접 확인하지 못했다.
- 실제 로그인 계정과 운영 DB 행으로는 확인하지 않았다.

## 남은 일

- 390px 실기기 확인. 버튼이 넘치면 `flex-wrap`으로 두 줄이 된다.
- 결정 필요: 실행 취소는 장면(`pose`)만 되돌린다. 추가 지시와 라이브 카메라는 실행 취소 대상이 아니다(QA-03과 같은 한계). 함께 되돌리려면 실행 취소 기록에 추가 지시와 라이브 카메라를 넣어야 한다.
- 편집 여부는 `pose`와 추가 지시로만 판단한다. 카메라만 돌린 상태에서는 묻지 않고 바꾼다.
- 내 작품 목록 응답에 `kind`가 없어서 컨셉아트에도 버튼이 보인다. 누르면 "이 작품에는 작업실에서 열 장면이 없어요." 토스트가 뜬다. 숨기려면 `GET /api/generations` 목록에 `kind`를 더해야 한다(이번 작업의 담당 밖).
- 로그인 직후 대기 중이던 생성(`lib/local/pending.ts`)을 복원하는 경로가 이어하기보다 늦게 끝나면 이어하기 장면을 덮어쓸 수 있다. 두 흐름이 동시에 일어나는 경우는 드물어 그대로 두었다.
- 옛 리그·3인 장면은 열지 않는다. 운영 DB에 이런 행이 얼마나 있는지는 세지 않았다.
