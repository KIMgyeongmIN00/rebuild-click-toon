# app/(app)/workshop/ — 포즈 작업실 화면

루트: [../../../AGENTS.md](../../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

`page.tsx`(1,300줄 내외)가 작업실 전체 상태를 가진 조립자다. 3D·패널 조각은 `components/pose-editor/`(캔버스 `workshop/workshop-canvas.tsx`, 세부조정 `workshop/adjust-tab.tsx`).

## 규칙
- 편집기 상태(저장 안 함): 관절 선택, 보기 옵션, 관절 회전 제한, PC 패널 접기(52px 막대), 포즈 복사본.
- 상태: 장면(`types/pose.ts`의 `PoseState`), 실행 취소(`lib/ui/use-undo-history.ts`), 생성 진행(`useGeneration()`), 잔액(`quotaQuery`).
- URL 파라미터: `character`, `q`, `preset`, `duo`, `saved`, `from`(+`mode=full`), `style`, `photo=1`, `prompt`, `demo`, `resume`(내 작품의 "작업실에서 이어하기", 본인 생성 기록의 장면 — `lib/pose/resume-scene.ts`, 편집한 장면이 있으면 `useConfirm`으로 묻고 실행 취소 가능한 변경으로 적용). 새 파라미터는 여기 목록에 추가한다. `style`의 옛 ID는 `currentStyleOf`로 바꾼다.
- 생성 요청 바디(style, background, figures, 카메라, 추가 프롬프트)는 `types/pose.ts` 스키마를 따른다. 저장 설정에도 같은 값을 넣는다(`lib/pose/saved-scenes.ts`).
- 비로그인도 편집 가능, 업로드·생성은 로그인 후. 로그인 유도 시 장면을 `lib/local/pending.ts`로 보존하고, 돌아오면 복원한 뒤 알림의 "이어서 생성"을 눌러야 생성한다(크레딧을 쓰므로 자동 생성 금지).
- 새 이미지 생성은 요청 직전에 `useConfirm`으로 한 번 묻는다(문구는 `lib/ui/generation-confirm.ts`, 프레임 밖 인물 안내도 같은 창). "이어서 생성" 창을 거친 요청은 프레임 밖 인물이 있을 때만 다시 묻는다. 결과 툴바의 "같은 조건으로 재시도"는 묻지 않는다.
- 버튼 활성화는 `generationsLeft()` 표시용 계산. 실제 가능 여부는 서버 응답.
- 에러는 `lib/ui/friendly-error.ts`로 토스트.
- `poseDebug` 패널은 development에서만.

## 같이 바꿀 것
- 생성 설정 항목: `components/pose-editor/workshop/`, `app/api/generate/`, `lib/providers/prompt.ts`, `scripts/test-workshop-tabs.cjs`.
