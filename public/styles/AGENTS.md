# public/styles/ — 그림 스타일 예시

루트: [../../AGENTS.md](../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

| 경로 | 내용 |
| --- | --- |
| `ref/<id>.jpg` | 1024px 원본 — 생성 시 STYLE REFERENCE로 모델에 보냄 |
| `thumb/<id>.jpg` | 240px 선택 카드 썸네일 |
| `bg/auto.jpg`, `bg/white.jpg` | 자동 배경 ON/OFF 카드(기획 원본 이미지) |
| `*.jpg` (루트) | 옛 스타일 예시(legacy, 옛 기록 표시용) |

## 규칙
- `<id>`는 `lib/pose/paint-styles.ts`의 스타일 ID와 같아야 한다.
- 원본은 `docs/request-dev/image-style-request`의 기획자 예시. 임의로 만든 그림으로 바꾸지 않는다.
- 옛 예시는 지우지 않는다.
