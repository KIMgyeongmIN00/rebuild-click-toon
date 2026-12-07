# components/account/ — 마이페이지 패널

루트: [../../AGENTS.md](../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

`plan-panel`(이용권 카드 → "요금제에서 구매하기" `/pricing`), `credits-panel`(크레딧 내역), `usage-panel`(사용 내역), `payments-panel`(결제 내역), `delete-account`(탈퇴), `format.ts`(표시 형식).

## 규칙
- 무료 플랜은 "무료 생성 N회", 유료 재화만 "크레딧". 둘을 섞지 않는다(`lib/quota.ts`).
- 원장 사유(`LedgerEntry` reason: 지급·차감·환불·만료·회수 등)는 `lib/data/queries.ts` 타입과 맞춘다.
- 탈퇴는 계정 삭제 및 파일 순차 정리 안내 + 확인 입력. 브라우저 confirm 금지.
