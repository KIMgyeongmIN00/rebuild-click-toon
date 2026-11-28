# supabase/ — DB 스키마 · RPC · 메일 템플릿

상위: [../AGENTS.md](../AGENTS.md)

## 폴더

| 경로 | 하는 일 |
| --- | --- |
| `bootstrap/` | **현행 마이그레이션 체인.** `0001_rebuild_beta.sql`(빈 DB 초기화) ~ `000N_*.sql`. 파일마다 `000N_*_verify.sql` 쌍 |
| `migrations/` | 초기 체인 `0001`~`0016`. `0015`·`0016`은 운영 DB에 적용됨. **새 파일을 추가하지 않는다**. `bootstrap/0001`과 섞어 실행하지 않는다 |
| `templates/` | Supabase Auth 메일 템플릿. 대시보드에 수동 반영(에이전트가 적용하지 않음) |

적용된 bootstrap: 0001 베타 · 0002 생성 빈도·재시도 · 0003 시간당 예외 · 0004 플랜·일일 무료 · 0005 무료 누적 · 0006 PayApp 주문 · 0007 유료 플랜 규칙·환불 금액 · 0008 회원 탈퇴 · 0009 사진→포즈 사용량 · 0010 크레딧 가격(20/10).

## 새 DB 변경 절차

1. 다음 번호로 `bootstrap/000N_<이름>.sql`과 `bootstrap/000N_<이름>_verify.sql`을 만든다.
2. 마이그레이션 규칙:
   - 함수는 `security definer` + `set search_path = ''`(이름은 `public.<테이블>`로 전부 명시), `revoke … from anon, authenticated`, 필요한 역할에만 `grant`.
   - 새 테이블은 RLS 켜기. 기본은 service_role만 접근.
   - 돈·크레딧 판단은 함수 안에서 행 잠금과 함께 한 번에.
   - 이미 적용된 파일은 고치지 않는다. 바꿀 땐 새 번호에서 `create or replace`.
3. verify 규칙: `begin; … rollback;`. 픽스처를 만들고 경계 사례를 단언, 성공 시 `VERIFY_OK` 출력. 기존 데이터에 의존하지 않는다.
4. 드라이런: 마이그레이션 + verify를 한 트랜잭션으로 이어 붙여 롤백 실행 → `VERIFY_OK` 확인.
5. **운영 적용은 사용자 확인 후.** 적용 후 결과를 보고하고 `docs/rebuild` 관련 문서(예: `generation-limits.md`)를 갱신.

## 규칙

- 연결 문자열·비밀번호를 출력하지 않는다.
- 데이터 삭제·이름 변경·대량 업데이트는 별도 확인. 기본은 추가형 변경.
- RPC 시그니처를 바꾸면 호출하는 `app/api` 라우트와 테스트를 같이 바꾼다(`grep -r 'rpc("<이름>"'`).
- 스키마 정리 문서 `docs/rebuild/beta-database-erd.md`는 0001 기준이라 0006 이후가 빠져 있다. 실제 기준은 bootstrap SQL.
