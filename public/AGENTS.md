# public/ — 정적 파일

상위: [../AGENTS.md](../AGENTS.md)

Cloudflare `ASSETS` 바인딩으로 그대로 서빙된다. 서버 코드에서 읽을 때는 파일 시스템이 아니라 `new URL(path, APP_URL)`로 fetch한다(Worker에는 파일 시스템이 없다).

| 경로 | 내용 |
| --- | --- |
| `styles/ref/<id>.jpg` | 스타일 예시 원본(1024px) — 생성 시 STYLE REFERENCE로 모델에 보냄 |
| `styles/thumb/<id>.jpg` | 선택 카드 썸네일(240px) |
| `styles/bg/auto.jpg`, `white.jpg` | 자동 배경 ON/OFF 카드 |
| `styles/*.jpg` (루트) | 옛 스타일 예시(legacy) |
| `models/ultimate-bony.glb`, `models/bony.glb` | 새 리그 / 옛 리그 |
| `examples/` | 시작용 예시 캐릭터 |
| `ex-feed/`, `demo/` | 홈 예시 피드, 시연 이미지 |
| `brand/` | 로고 |
| `llms.txt` | AI 검색용 서비스 요약 — 가격·규칙이 바뀌면 고친다 |

## 규칙

- 새 이미지·글꼴·3D 자산은 라이선스를 `docs/rebuild/asset-licenses.md`에 먼저 기록한다.
- 이미지는 용도에 맞게 줄여서 넣는다(썸네일 240px, 참고 이미지 1024px, JPG).
- 파일명은 코드의 ID와 같게(`styles/ref/color_cel.jpg` ↔ `color_cel`).
- `models/Ultimate_Bony_v1.0.5.rar`, `file.svg`·`next.svg` 등 템플릿 잔여물은 지우기 전에 사용자 확인.
