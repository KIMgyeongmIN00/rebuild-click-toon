# components/pose-editor/workshop/ — 작업실 탭

루트: [../../../AGENTS.md](../../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

| 파일 | 하는 일 |
| --- | --- |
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

## 같이 바꿀 것
- `scripts/test-workshop-tabs.cjs`, `lib/providers/prompt.ts`.
