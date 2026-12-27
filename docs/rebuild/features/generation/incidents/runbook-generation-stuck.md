# 런북: 생성이 멈췄다 · "이미 생성 중"으로 막힌다

적은 날: 2026-12-02 · 첫 사례: [2026-12-02-stuck-generation.md](2026-12-02-stuck-generation.md)

## 실행 임대가 켜진 경우

적은 날: 2026-12-18

0023 적용 후 승인된 환경에서 서버 권한으로 `select * from public.generation_delivery_audit();`를 조회한다. `uncertain`은 제출 후 결과 미확정, `stored_not_done`은 결과 예약 후 완료 미기록이다. 같은 생성 요청을 수동 재발행하지 않는다. 서명된 발행기 호출 기록과 결과 확인 가능 여부를 대조하고, R2 오류가 있으면 저장소 정상화 후 다음 주기에서 확인한다. 과거 대기 행은 별도 대사한다. [검수 및 중단 기준](../../../common/sprint-J.md)

## 증상

- 작업실에서 "생성 중"이 끝나지 않는다.
- 새로 생성을 누르면 "이미 생성 중인 작업이 있습니다"(`GENERATION_IN_PROGRESS`).
- 생성 실패 안내에 "시간 초과"가 뜬다.

**먼저 관리자 '생성 작업' 화면(`/admin/generations`)을 본다.** 멈춘 단계, 실패 이유, 발송 시도와 크레딧 반환 여부가 나온다. 더 필요하면 아래 진단을 돌린다.

## 1. 진단 (읽기 전용, 1분)

메인 체크아웃(`.env.rebuild.input`이 있는 곳)에서:

```bash
node scripts/diagnose-generation.mjs --stuck              # 지금 멈춘 작업 전부
node scripts/diagnose-generation.mjs --owner <user-id>    # 한 사용자의 최근 10건
node scripts/diagnose-generation.mjs <generation-id>      # 한 건
```

사용자 ID는 운영 DB `auth.users`에서 찾는다. 이메일은 명령 인자·문서·커밋에 남기지 않는다.

출력의 `판정`과 `다음`을 따른다. 주요 판정:

| 판정 | 뜻 | 할 일 |
| --- | --- | --- |
| QStash에 메시지가 없다 | DB 등록 후 발행 실패 | 20분 안에 회수된다. 급하면 2번 |
| QStash는 전달했는데 작업을 잡지 못했다 (401) | 서명 검증 실패 | `APP_URL`, QStash 서명 키 시크릿 확인 |
| … (500) | `/api/jobs/run` 오류 | Workers Logs `[jobs run]` |
| 실행 중 — 15분을 넘었다 | AI 호출 중 Worker 종료·시간 초과 | Workers Logs `[jobs run]`, 150분에 회수 |
| 발행 실패 → 즉시 실패·환불됨 | 이번 대비책이 작동함 | 반복되면 Workers Logs `[jobs dispatch]` |
| 완료 (첫 전달 실패 후 재시도로 성공) | 일시 오류 | 반복되면 원인 조사 |

**DLQ에서 바로 재전송하지 않는다.** 중복으로 처리돼 전달되지 않고 DLQ 항목만 사라질 수 있다. [확인 기록](../../../common/2026-12-27-qstash-recovery-check.md#dlq에서-직접-재전송하지-않는다)

## 2. 즉시 풀어 주기 (운영 DB 쓰기 — 사용자 확인 후)

회수 작업과 같은 처리다. `result_path`가 있으면(완료) 건드리지 않는다.

```sql
with f as (
  update public.generations
     set status = 'failed', error_message = '시간 초과 — <사유> (수동 정리)', updated_at = now()
   where id = '<generation-id>' and status in ('queued','processing') and result_path is null
  returning id)
select f.id, public.credit_refund(f.id) from f;
```

`error_message`에 "시간 초과"를 넣으면 화면에 시간 초과 안내가 뜬다(`friendlyGenerationFailure`). 실행 후 진단을 다시 돌려 `운영자가 수동으로 실패 처리`인지 확인한다.

## 3. 원인 확인용 도구와 접근

| 도구 | 접근 | 주의 |
| --- | --- | --- |
| 운영 DB | Supabase Management API, `.env.rebuild.input`의 `REBUILD_SUPABASE_ACCESS_TOKEN`·`REBUILD_SUPABASE_PROJECT_REF` | 값 출력 금지. 쓰기는 사용자 확인 |
| QStash 로그 | Upstash 관리 API(`REBUILD_UPSTASH_EMAIL`·`REBUILD_UPSTASH_DEVELOPER_API_KEY`) → `GET /v2/qstash/users`의 **us-east-1** 계정 `read_only_token` → `https://qstash-us-east-1.upstash.io/v2/logs` | 리전별로 계정이 따로다. eu-central-1 계정은 비어 있다. 메시지 본문의 `generationId`로 찾는다 |
| Worker 로그 | Cloudflare 대시보드 Workers Logs, 또는 `wrangler tail`(실시간) | 2026-12-02부터 보관. 토큰은 IP 제한이 있어 새 장소에서는 허용 목록 추가 필요 |

Worker 로그에서 찾을 말: `[generate enqueue]`, `[jobs dispatch] publish failed`, `[jobs run] claim failed`, `[jobs run] generation failed`, `[jobs/reap]`.

## 4. 끝나면

- 새 원인이면 `docs/rebuild/features/generation/incidents/<날짜>-<주제>.md`로 기록한다([AGENTS.md](AGENTS.md)의 틀).
- 이 런북의 판정표·도구가 바뀌었으면 고친다. 진단 판정을 바꾸면 `scripts/test-diagnose-generation.mjs`도 함께.
