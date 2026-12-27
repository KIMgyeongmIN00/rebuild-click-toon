# public/ — 정적 파일

루트: [../AGENTS.md](../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

Cloudflare `ASSETS` 바인딩으로 서빙. 서버 코드에서는 `new URL(path, APP_URL)`로 fetch한다(Worker에는 파일 시스템이 없다).

## 하위 문서
- [styles/AGENTS.md](./styles/AGENTS.md) — 그림 스타일 예시
- [models/AGENTS.md](./models/AGENTS.md) — 3D 모델

## 이 문서가 직접 담당하는 곳
| 경로 | 내용 |
| --- | --- |
| `examples/` | 시작용 예시 캐릭터 |
| `ex-feed/`, `demo/` | 홈 예시 피드, 시연 이미지 |
| `_headers` | Cloudflare 정적 파일 응답 헤더. 이름에 해시가 있는 `/_next/static/*`만 1년 보관한다. 다른 경로는 이름이 그대로라 넣지 않는다 |
| `brand/` | 로고. 원본 PNG와 잘라 낸 파생본 `-nav`(메뉴)·`-wide`(로그인). 원본을 바꾸면 파생본도 갱신한다 |

## 규칙
- 새 이미지·글꼴·3D 자산은 라이선스를 `docs/rebuild/common/asset-licenses.md`에 먼저 기록.
- 새 이미지는 고화질 WebP(표시 크기 2배 이상) — 기준은 [DESIGN.md 5장](../DESIGN.md#5-이미지-개편). 파일명은 코드 ID와 같게.
- `file.svg`·`next.svg`·`vercel.svg`·`globe.svg`·`window.svg`·`human_with_joint.glb` 등 잔여물은 지우기 전 사용자 확인.
- `ex-feed/*-400.webp`와 `ex-feed/*.webp`는 예시 피드 카드용 400px·원본 폭 파생본이다. 원본 JPG는 상세 화면에 유지하며, 원본이 작은 이미지는 확대하지 않는다. 예시 JPG를 바꾸면 파생본도 갱신한다.
