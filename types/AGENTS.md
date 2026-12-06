# types/ — 저장 데이터 스키마

루트: [../AGENTS.md](../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

| 파일 | 하는 일 |
| --- | --- |
| `pose.ts` | 장면 `PoseState`: 피규어(최대 2체), 리그 포즈, 카메라, 캔버스, 조명, `style`, `background`(auto·white·transparent, 값은 추가만), 렌더 모드. `DEFAULT_POSE`, `parsePoseState`, `CANVAS_SIZES` |
| `character.ts` | `characterMetaSchema`, `CharacterWithUrls` |

## 규칙
- 이 zod 스키마로 **이미 저장된 데이터**(생성 기록, 저장 장면, 공개 자세, localStorage)를 다시 파싱한다.
- 새 필드는 `.optional()`, 값이 없을 때의 옛 동작을 유지.
- 필드 이름 변경·삭제·enum 값 삭제 금지. 읽을 때 변환한다(예: `currentStyleOf`).
- 피규어 상한(2)은 정체성 품질 기준 — 바꾸려면 사용자 확인.

## 같이 바꿀 것
- `lib/pose/saved-scenes.ts`, `lib/feed`, `lib/server/feed.ts`, `lib/generation/figures.ts`, `scripts/test-generation-snapshot.cjs`·`test-saved-poses-api.cjs`·`test-workshop-tabs.cjs`.
