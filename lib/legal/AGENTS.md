# lib/legal/ — 사업자 정보 · 동의

루트: [../../AGENTS.md](../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

| 파일 | 하는 일 |
| --- | --- |
| `business.ts` | 상호·대표·사업자번호·연락처·이메일 — **단일 출처**. 푸터·약관·환불 정책이 참조 |
| `agreements.ts` | 필수·선택 동의 항목, `hasRequiredAgreements`(`proxy.ts`가 사용) |

## 규칙
- 상호 정식 표기는 확인 중(TODO). 임의로 바꾸지 않는다.
- 가입·동의 화면은 `agreements`와 `agreed_at`을 저장한다. `proxy.ts`는 필수 항목 중 `true`가 아닌 값이 있으면 인증·정책 경로를 제외한 페이지에서 `/auth/consent`로 보낸다. 문구 변경만으로 재동의를 요구하는 버전 검사는 없다. 필수 항목 변경은 사용자 확인 후 진행한다.
- 문서 화면 규칙은 `app/(app)/policy/AGENTS.md`.
