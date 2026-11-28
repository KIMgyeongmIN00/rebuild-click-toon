# lib/legal/ — 사업자 정보 · 동의

루트: [../../AGENTS.md](../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

| 파일 | 하는 일 |
| --- | --- |
| `business.ts` | 상호·대표·사업자번호·연락처·이메일 — **단일 출처**. 푸터·약관·환불 정책이 참조 |
| `agreements.ts` | 필수 동의 항목·버전, `hasRequiredAgreements`(`proxy.ts`가 사용) |

## 규칙
- 상호 정식 표기는 확인 중(TODO). 임의로 바꾸지 않는다.
- 동의 버전을 올리면 기존 사용자가 `/auth/consent`로 가게 된다 — 사용자 확인.
- 문서 화면 규칙은 `app/(app)/policy/AGENTS.md`.
