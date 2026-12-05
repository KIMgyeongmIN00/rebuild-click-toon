# QA-04 프레임 밖 확인과 앱 확인 창

2026-12-05 · 브랜치 `fix/qa-04-app-confirm-dialog` · 관련: [QA 백로그](../../common/2026-12-05-ai-qa-backlog.md) QA-04, [QA-01 카메라 스냅샷](2026-12-05-qa-01-camera-snapshot.md)(`layout[i].landmarks`)

## 문제

1. 작업실에서 인물을 출력 프레임 밖으로 옮기고 생성을 누르면 브라우저 기본 `confirm` 창이 떴다. 앱 디자인과 다르고, 모바일 브라우저마다 모양과 문구가 달랐다.
2. 같은 기본 창이 캐릭터 삭제, 새 모델 작업실의 인물 수 줄이기에도 쓰였다. DESIGN.md 3장은 브라우저 `alert`/`confirm`을 금지한다.
3. 확인 여부를 인물 **중심점** 하나로만 정했다. 반신 구도로 가까이 당기면 골반 근처인 중심점이 프레임 아래로 나가서, 일부러 허리 아래를 자른 구도에도 경고가 떴다. 반대로 중심점만 안에 있고 머리가 밖에 있는 경우는 걸러지지 않았다.
4. 기존 흐름은 결과 화면을 지우고 대기 화면(`requesting`)을 띄운 뒤에 물었다. 취소해도 직전 결과가 사라지고 `generation_requested` 이벤트가 이미 기록됐다.

## 원인 분석

| 원인 | 근거(수정 전) |
| --- | --- |
| 생성 전 확인이 `window.confirm`이고 기준이 중심점(`layout.x/y`)뿐이다. | `app/(app)/workshop/page.tsx` 944–947행 |
| 확인보다 먼저 `setRequesting(true)`, 결과 초기화, `track("generation_requested")`가 실행된다. | 같은 파일 931–941행 |
| 캐릭터 삭제 확인이 `confirm()`이다. | `app/(app)/characters/[id]/page.tsx` 76행 |
| 인물 수 줄이기 확인이 `window.confirm`이다. | `components/pose-editor/ultimate-rig-studio.tsx` 327행 |
| 공통 확인 창이 없어 화면마다 따로 만들었다. 같은 모양의 창은 `resume-generation-dialog.tsx`, `save-scene-dialog.tsx`처럼 용도별로만 있었다. | `components/ui/`에 dialog 없음, 포커스 훅 `lib/ui/use-dialog-focus.ts`만 공용 |

## 해결 방안

### 1. 공통 확인 창 `components/ui/confirm-dialog.tsx`

- `useConfirm()`이 `{ confirm, dialog }`를 돌려준다. 화면은 `{dialog}`를 렌더하고 `if (!(await confirm({ title, description, confirmLabel, tone }))) return;`처럼 쓴다. layout에 Provider를 추가하지 않아도 된다.
- 접근성: `role="alertdialog"`, `aria-modal="true"`, 제목·설명을 `aria-labelledby`/`aria-describedby`로 연결한다. 포커스 가두기와 닫힐 때 포커스 복귀는 기존 `useDialogFocus`를 재사용한다. 처음 포커스는 DOM상 먼저 오는 **취소** 버튼이라 Enter 한 번으로 실행되지 않는다. Esc와 바깥 클릭은 취소다. Esc는 capture 단계에서 막아 뒤 화면의 Esc 단축키(관절 선택 해제 등)가 같이 돌지 않는다. 작업실의 Ctrl+Z·Ctrl+S 단축키는 `[aria-modal="true"]`가 있으면 멈추므로 확인 창에도 그대로 적용된다.
- 한 번만 끝난다: 첫 클릭에서 대기 중인 요청을 비우고 resolve하므로 연타해도 `true`는 한 번이다. 새 확인이 오거나 화면이 사라지면 열려 있던 확인은 `false`로 끝난다.
- 모양: 토큰만 사용(배경 `--foreground`/60 스크림, `--background` 패널), 버튼 `rounded-md`, 모바일은 하단 시트(`rounded-t-xl`, 버튼 전체 폭 `h-10`, safe-area 하단 여백), `sm` 이상은 가운데 `rounded-xl` 창. `tone: "danger"`면 확인 버튼이 `danger` variant. 진행 오버레이(`z-[60]`) 위에 오도록 `z-[70]`.

### 2. 생성 전 프레임 밖 판단 `lib/pose/frame-check.ts`

QA-01이 캡처 배치에 채우는 `landmarks`(머리·가슴·골반·무릎·발 화면 좌표)를 쓴다. 순수 함수 `isFigureOutOfFrame`/`figuresOutOfFrame`.

| 상황 | 결과 |
| --- | --- |
| 머리와 가슴이 프레임 안 | 묻지 않음(허리 아래를 일부러 자른 반신·가슴 위 구도) |
| 아는 지점이 모두 밖 | 묻기(인물 전체가 밖) |
| 머리와 골반이 모두 밖 | 묻기(대부분 밖) |
| 머리·골반 중 좌표가 없는 것이 있음 | 아는 지점의 절반 이상이 밖이면 묻기 |
| `landmarks`가 없음(옛 리그 피규어, 옛 캡처) | 중심점이 밖일 때만 묻기(이전 동작) |

머리만 잘리고 골반이 안에 있는 경우는 묻지 않는다. 대부분 보이고, 묻는 범위를 넓히면 의도한 클로즈업에도 창이 뜨기 때문이다.

### 3. 생성 흐름 순서 `app/(app)/workshop/page.tsx` `generate()`

1. 로그인·캐릭터 배정 확인(기존).
2. `startingRef`로 같은 누름이 끝날 때까지 다음 누름을 무시한다. 캡처와 확인 창은 `requesting`보다 앞이라 `busy`로는 막히지 않기 때문이다.
3. 캡처 → 프레임 밖 판단 → 필요하면 확인 창("1번, 2번 인물이 출력 프레임 밖에 있어요", 버튼 "구도 다시 잡기"/"이대로 생성").
4. 확인한 뒤에야 `requesting`, 결과 초기화, `generation_requested` 이벤트, `/api/generate` 요청. **취소하면 API 요청도 차감도 없고 직전 결과가 그대로 남는다.**
5. 캡처 실패는 기존처럼 실패 화면(`requestFailure`)으로 보여 준다. 분석 이벤트 이름과 `stage` 값은 바꾸지 않았다.

캐릭터 삭제는 `tone: "danger"` 확인 후 DELETE를 한 번 보내고, `deleting` ref로 질문부터 응답까지 중복 요청을 막는다. 인물 수 줄이기는 확인 전까지 select 값이 바뀌지 않는다(제어 컴포넌트).

### 4. 알림 사용 기준

| 성격 | 수단 |
| --- | --- |
| 지나가는 알림(저장 완료, 일시 오류, 로그인 필요) | Sonner 토스트(`app/layout.tsx`의 `Toaster` 하나) |
| 입력 오류 | 해당 입력·패널 안 인라인 문구 |
| 되돌리기 어렵거나 비용이 드는 동작의 확인 | `useConfirm()` 공통 확인 창 |
| 오래 걸리는 작업(생성 대기) | 진행 UI(`BusyOverlay`, 생성 Provider) |
| 브라우저 동작으로 남기는 것 | PayApp 결제 팝업(`components/payments/payapp-button.tsx`), 브라우저 이탈 확인(QA-08 `beforeunload`) |

DESIGN.md 3장 "다이얼로그" 항목에 같은 기준을 적었다.

## 측정 방법과 성과

| 항목 | 방법 | 결과 |
| --- | --- | --- |
| 브라우저 기본 창 제거 | `grep -rnE 'window\.confirm\|window\.alert\|[^a-zA-Z.]alert\(\|[^a-zA-Z.]confirm\("' app components lib` | 0건(수정 전 3건) |
| 프레임 밖 판단 규칙 | `node --test scripts/test-frame-check.cjs` — 전신 안, 반신·가슴 위 의도적 잘림(중심점이 밖이어도), 전체 밖, 다리만 보임, 오른쪽으로 절반 넘어감, 머리만 잘림, 좌표 일부 없음, 옛 캡처 중심점 | 8/8 통과 |
| 타입·린트 | `npx tsc --noEmit`(`.next/types/` 기존 오류 제외), `npm run lint` | 오류 없음 |
| 전체 테스트 | `npm test` | 249개 중 245 통과. 실패 4개(`test-guest-editor`, `test-pose-control-panel`, `test-ultimate-handle-ui`, `test-ultimate-pose-storage`)는 `localhost:1059` 개발 서버가 필요한 브라우저 테스트로, 서버 없이 실행해 접속 실패 |

**검증하지 못한 것:** 이 작업 트리에는 env 파일이 없어 개발 서버로 PC·390px 화면, 키보드 Tab·Esc, 스크린 리더 공지를 직접 확인하지 못했다. 아래 "남은 일"의 수동 검수가 필요하다.

## 남은 일

- 수동 검수(PC·390px): 작업실에서 인물을 프레임 밖으로 옮겨 생성 → 창이 뜨고 처음 포커스가 "구도 다시 잡기", Tab이 창 안에서만 돎, Esc·바깥 클릭·취소 시 네트워크 탭에 `/api/generate`가 없음, 확인 시 요청 1건, 닫힌 뒤 생성 버튼으로 포커스 복귀. 반신으로 당긴 구도에서는 창이 뜨지 않음. 캐릭터 삭제, 새 모델 작업실 인물 수 2→1도 같은 항목.
- VoiceOver/TalkBack에서 `alertdialog` 제목·설명을 읽는지 확인.
- 중복 토스트: 이번 변경은 토스트를 추가하지 않았다. 화면별 중복 토스트(같은 오류를 두 번 띄우는 경우) 점검은 따로 한다.
- 옛 리그 피규어는 `landmarks`가 없어 중심점 기준이 남는다. 옛 리그에도 신체 지점 투영을 넣을지는 QA-01 후속에서 정한다.
- 다른 용도별 다이얼로그(`resume-generation-dialog`, `save-scene-dialog`)는 그대로 두었다. 공통 셸로 합칠지는 별도로 정한다.
