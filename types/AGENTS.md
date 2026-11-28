# types/ — 저장 데이터 스키마

상위: [../AGENTS.md](../AGENTS.md)

| 파일 | 하는 일 |
| --- | --- |
| `pose.ts` | 장면(`PoseState`): 피규어(최대 2체), 리그 포즈, 카메라, 캔버스 크기, 조명, `style`, `background`, 렌더 모드. `DEFAULT_POSE`, `parsePoseState` |
| `character.ts` | 캐릭터 메타(`characterMetaSchema`), 화면용 `CharacterWithUrls` |

## 규칙

- 이 zod 스키마로 **이미 저장된 데이터**(생성 기록, 저장 장면, 공개 자세, localStorage)를 다시 파싱한다. 파싱이 실패하면 옛 기록이 깨진다.
- 새 필드는 `.optional()`로 추가하고, 값이 없을 때의 옛 동작을 코드에서 유지한다(예: `background` 없음 = 예전 배경 처리).
- 필드 이름 변경·삭제·enum 값 삭제 금지. 필요하면 새 필드를 추가하고 읽을 때 옛 값을 변환한다(예: `currentStyleOf`).
- 피규어 수 상한(2)은 캐릭터 정체성 품질 기준이다. 바꾸려면 사용자 확인.

## 같이 바꿀 것

- `lib/pose/saved-scenes.ts`, `lib/feed/types.ts`, `lib/server/feed.ts`, `lib/generation/figures.ts`, 관련 테스트(`test-generation-snapshot.cjs`, `test-saved-poses-api.cjs`, `test-workshop-tabs.cjs`).
