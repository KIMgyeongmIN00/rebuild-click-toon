# lib/legal/ — 사업자 정보 · 동의

루트: [../../AGENTS.md](../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

| 파일 | 하는 일 |
| --- | --- |
| `business.ts` | 상호·대표·사업자번호·연락처·이메일 — **단일 출처**. www 랜딩 푸터·약관·환불 정책이 참조 |
| `agreements.ts` | 필수·선택 동의 항목, `hasRequiredAgreements`(`proxy.ts`가 사용) |

## 규칙
- 상호 정식 표기는 확인 중(TODO). 임의로 바꾸지 않는다.
- 가입·동의 화면은 `agreementRecord`로 `agreements`·`agreement_versions`·`agreed_at`을 저장한다. `proxy.ts`는 필수 항목 중 `true`가 아닌 값이 있으면 인증·정책 경로를 제외한 페이지에서 `/auth/consent`로 보낸다. 약관이 바뀌어 재동의가 필요하면 해당 항목의 `version`을 올리고, 새 약관은 항목을 추가한다. 동의 화면은 그 회원이 아직 동의하지 않은 필수 항목만 보여 주고 나머지 답은 유지한다(`agreement_versions`, 기록이 없는 기존 회원은 1). 올리면 전 회원이 동의할 때까지 막히므로 사용자 확인 후 진행한다.
- 만 14세 확인은 가입·동의 화면의 필수 체크박스로만 받는다(본인인증 없음, 2026-12-26 결정). 새로 만드는 API(생성·캐릭터 등록·자세 저장·사진 분석·주문)는 `hasRequiredAgreements`가 아니면 403 `AGREEMENTS_REQUIRED`다. 만 14세 미만 확인·보호자 삭제 요청 시 즉시 정지·파기 조항은 이용약관 제4조와 처리방침 7항에 있다.
- 문서 화면 규칙은 `app/(app)/policy/AGENTS.md`.
