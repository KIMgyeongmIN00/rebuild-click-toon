# app/(app)/charge/ — 결제 복귀 화면

루트: [../../../AGENTS.md](../../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

| 파일 | 하는 일 |
| --- | --- |
| `page.tsx` | `redirect("/pricing")`만 한다 |
| `success/page.tsx` | 팝업·iframe 안에서 열리면 opener/top의 주소를 이 URL로 바꾸고 스스로 닫는다. 주문 결과 표시 |
| `fail/page.tsx` | 실패 안내 |

## 규칙
- 이 화면들은 **표시용**이다. 결제 완료 판단은 `app/api/payments`의 feedback 통보뿐.
- `?order=`는 `pa_[0-9a-f]{32}` 형식만 받는다.
