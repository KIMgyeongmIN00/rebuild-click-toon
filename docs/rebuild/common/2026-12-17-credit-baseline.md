# 격리 DB에서 재현한 생성 실패와 이용권 지급 차이

적은 날: 2026-12-17

[큐 설계](2026-12-17-queue-refund.md) · [이용권 정책](2026-12-16-policy-research.md)

**서로 다른 두 문제를 재현했다.** 하나는 생성 실패 확정과 차감 반환 사이의 중단이고, 다른 하나는 이용권 주문과 결제 통지 사이의 플랜 변경이다. 둘 다 합성 데이터 실험이다. 운영 사용자 피해 건수나 빈도는 확인하지 않았다.

## 관측 결과

적은 날: 2026-12-17

| 실험 단계 | 지갑 | 누적 반환 행 | 누적 pending | 해석 |
| --- | ---: | ---: | ---: | --- |
| 유료 포즈 1건 접수 | 980 | 0 | 1 | 1,000에서 20 차감 |
| 실패만 커밋하고 반환 호출 생략 후 재검사 | 980 | 0 | 1 | 회수기의 상태 조건으로 이미 실패한 행을 찾지 못했다 |
| 같은 생성 ID의 반환 함수를 두 번 호출 | 1,000 | 1 | 1 | 반환 함수 자체는 한 번만 반영했다 |
| 두 번째 생성에서 실패 갱신 직후 트랜잭션 취소, 다시 한 트랜잭션으로 종료·반환 | 1,000 | 2 | 2 | 취소 직후 queued가 유지됐다. 재처리 후 두 건에 각각 한 번 반환됐다 |

별도 사용자로 가격 39,000원·주문량 1,000을 고정하고 결제 통지 전에 Basic의 월 지급량만 1,100으로 바꿨다. 결제 확정 후 지갑과 주문량의 차이는 **+100**이었다. 실험 후 해당 트랜잭션을 취소했다. 다음 구현에서 두 번째 실험의 목표는 차이 0이다.

**검증 범위**는 기준 커밋 `128dad5`, Node 23.6.0, 메모리 PGlite 0.6.2, [bootstrap](../../../supabase/bootstrap/) 0001~0010 원문과 [0010 검증 SQL](../../../supabase/bootstrap/0010_credit_prices_verify.sql)이다. Auth와 Storage는 최소 스키마로 대체했다. 회수 조건에서 시간 필터를 빼 대상 범위를 넓혀도 failed는 제외된다. 발행기는 실행하지 않아 pending은 DB만의 결과다. 별도 세션 경합·후속 마이그레이션·RLS·실서비스 콜백은 검증하지 않았다.

## 재현 방법

적은 날: 2026-12-17

아래 두 블록을 임시 폴더에 각각 `repro.mjs`와 `fixture.sql`로 저장한다. 해당 폴더에 기존 오프라인 캐시의 `@electric-sql/pglite@0.6.2`를 준비하고 저장소 루트에서 `node <임시폴더>/repro.mjs`로 실행했다. DB 주소를 받지 않으며 연결은 메모리 안에만 만든다. SQL은 격리된 빈 DB 재현 전용이다.

관측값을 고정한 이 실험은 이전 동작을 재현하는 용도다. 제품 테스트에서는 차감 반환 누락과 지급량 차이를 0으로 단언하고 새 RPC를 통해 실행한다. 원래 검증 SQL에는 완료 행에 반환 함수를 직접 호출해 금액을 확인하는 사례가 있으므로 완료 상태 차단은 별도 종료 RPC 경계에서 시험한다.

```js
import {PGlite} from '@electric-sql/pglite'
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto'
import fs from 'node:fs'
const db = new PGlite({extensions:{pgcrypto}})
const root='supabase/bootstrap/'
const files=fs.readdirSync(root).filter(f=>f.endsWith('.sql')&&!f.includes('verify')).sort().slice(0,10)
let step='init'
try{
await db.exec('create role anon; create role authenticated; create role service_role; create schema auth; create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql as $$ select null::uuid $$; create schema storage; create table storage.buckets(id text primary key,name text,public boolean);')
for(const file of files){step=file;await db.exec(fs.readFileSync(root+file,'utf8'))}
step='verify'
await db.exec(fs.readFileSync(root+'0010_credit_prices_verify.sql','utf8'))
console.log('0010 OK')
step='test'
await db.exec(fs.readFileSync(new URL('fixture.sql',import.meta.url),'utf8'))
const results = (await db.query('select * from observed order by stage')).rows
console.table(results)
const expected = {'charged':[980,0,1], 'after recheck':[980,0,1], 'two repairs':[1000,1,1], 'single transaction retry':[1000,2,2]}
if(results.length!==4 || results.some(row=>String(expected[row.stage])!==String([row.balance,row.refunds,row.pending]))) throw Error('baseline changed')
}catch(e){console.log(step,e.message,e.detail,e.where);process.exitCode=1}
finally{await db.close()}
```

```sql
begin;
create temp table observed(stage text, balance int, refunds int, pending int);
insert into auth.users(id) values ('11000000-0000-4000-8000-000000000001');
insert into public.characters(id, owner, name, ref_path)
select '22000000-0000-4000-8000-000000000001',id,'fixture','fixture' from auth.users;
insert into payment_orders(order_id,user_id,pack_id,amount,credits,status,provider)
select 'fixture',id,'basic',39000,1000,'pending','payapp' from auth.users;
select complete_payapp_order('fixture','10001',39000,'card');
create temp table job as select enqueue_metered_generation(
 id,'openai','{}',null,null,'fixture-job',owner,'pose',array[id],null,false) as gid from characters;
create temp view snapshot as
select balance,(select count(*) from credit_ledger where reason='refund') as refunds,
(select count(*) from job_outbox where status='pending') as pending from wallets;
insert into observed select 'charged',* from snapshot;
commit;
begin;
update generations set status='failed' where id=(select gid from job) and status in ('queued','processing');
commit;
begin;
-- Commit the failed update but omit the next RPC to model an interruption.
with changed as (update generations set status='failed' where status in ('queued','processing')
 and result_path is null returning id) select credit_refund(id) from changed;
insert into observed select 'after recheck',* from snapshot;
select credit_refund(gid) from job;
select credit_refund(gid) from job;
insert into observed select 'two repairs',* from snapshot;
commit;
begin;
insert into auth.users(id) values ('11000000-0000-4000-8000-000000000002');
insert into payment_orders(order_id,user_id,pack_id,amount,credits,status,provider)
values ('second','11000000-0000-4000-8000-000000000002','basic',39000,1000,'pending','payapp');
update plans set monthly_credits=1100 where id='basic';
select complete_payapp_order('second','10002',39000,'card');
do $$ begin
 if (select w.balance - o.credits from payment_orders o join wallets w using(user_id)
  where order_id='second') is distinct from 100 then raise exception 'grant difference changed'; end if;
end $$;
rollback;
begin;
update generation_policy_events set created_at = now() - interval '2 hours';
create temp table other_job as select enqueue_metered_generation(
 id,'openai','{}',null,null,'control-job',owner,'pose',array[id],null,false) as gid from characters;
commit;
begin;
update generations set status='failed' where id=(select gid from other_job);
-- Abort the transaction at the same point as the split path.
rollback;
do $$ begin
 if (select status from generations where id=(select gid from other_job)) is distinct from 'queued'
 then raise exception 'rollback did not restore active status'; end if;
end $$;
begin;
with changed as (update generations set status='failed' where id=(select gid from other_job)
 and status in ('queued','processing') returning id) select credit_refund(id) from changed;
insert into observed select 'single transaction retry',* from snapshot;
commit;
```
