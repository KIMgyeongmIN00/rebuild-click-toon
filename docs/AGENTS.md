# docs/ — 기획 요청 · 결정 · 현황 문서

루트: [../AGENTS.md](../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

코드와 `AGENTS.md`가 우선. 문서는 결정의 배경과 남은 일을 기록한다.

## 하위 문서
- [refactor/AGENTS.md](./refactor/AGENTS.md) — Spring 중앙 API와 Next.js 개인화 SSR 계획
- [presentation/AGENTS.md](./presentation/AGENTS.md) — 비개발자 동료를 위한 기술 공유와 발표 참고자료
- [rebuild/AGENTS.md](./rebuild/AGENTS.md) — 설계·결정·현황 문서와 상태표
- [rebuild/features/rag/AGENTS.md](./rebuild/features/rag/AGENTS.md) — R2 이미지 이전과 pgvector RAG 계획

## 이 문서가 직접 담당하는 곳
| 경로 | 다루는 법 |
| --- | --- |
| `request-dev/` | 기획자 요청 원본(PDF, 이미지). **git 제외**, 읽기만. 새 요청 작업은 여기 원본부터 |
| `README.md` | 11-04 당시 문서 목록(과거) |

## 새 요청을 받았을 때
1. `request-dev/` 원본을 읽는다.
2. 기획서와 다르게 결정한 것은 `rebuild/common/request-<날짜>-decisions.md`로.
3. 남은 일은 담당 기능의 상세 기록에 체크박스로 남기고 [전체 TODO](rebuild/todo.md)에 상태와 링크를 반영한다.

## 규칙
- 이메일·키·연결 정보를 문서에 쓰지 않는다. 날짜는 YYYY-MM-DD.
