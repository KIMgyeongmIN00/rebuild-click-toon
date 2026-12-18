-- Synthetic transaction only. Requires 0022 and 0023. Ends with VERIFY_OK and rolls back.
begin;
insert into auth.users(id) values ('f1000000-0000-4000-8000-000000002301');
insert into public.characters(id,owner,name,ref_path) values
  ('f2000000-0000-4000-8000-000000002301','f1000000-0000-4000-8000-000000002301','fixture','fixture');

do $$
declare
  u uuid := 'f1000000-0000-4000-8000-000000002301';
  c uuid := 'f2000000-0000-4000-8000-000000002301';
  g uuid; g2 uuid; done_g uuid;
  e1 uuid; e2 uuid;
  ob record; cl record;
  rpc text; n integer; b boolean; t text; audit jsonb;
  out jsonb := '{"model":"m","prompt":"p","bytes":3,"sha256":"abc"}';
begin
  foreach rpc in array array[
    'public.enqueue_generation_for_publish(uuid,text,jsonb,text,text,text,uuid,text,uuid[],jsonb,boolean)',
    'public.enqueue_quality_retry_for_publish(uuid,uuid,text,boolean)',
    'public.claim_generation_publish(uuid,integer,integer)',
    'public.finish_generation_publish(uuid,uuid,text,integer)',
    'public.retry_generation_publish(uuid,uuid,text,integer)',
    'public.claim_generation_execution(uuid,integer,boolean,boolean)',
    'public.begin_generation_submission(uuid,uuid,integer)',
    'public.release_generation_execution(uuid,uuid)',
    'public.reserve_generation_result(uuid,uuid,text,jsonb,integer)',
    'public.confirm_generation_result(uuid,uuid,text,integer)',
    'public.release_generation_result(uuid,uuid,text)',
    'public.generation_recovery_candidates()',
    'public.record_generation_delivery_failure(text,text)',
    'public.generation_delivery_audit()'] loop
    if has_function_privilege('anon',rpc,'execute') or has_function_privilege('authenticated',rpc,'execute')
        or not has_function_privilege('service_role',rpc,'execute') then raise exception 'permissions %',rpc; end if;
  end loop;
  if has_table_privilege('anon','public.job_delivery_failures','select') or has_table_privilege('authenticated','public.job_delivery_failures','select')
    or has_table_privilege('service_role','public.job_delivery_failures','insert') then raise exception 'table permissions'; end if;

  -- Calls with side effects are made one statement at a time: the order inside one
  -- boolean expression is not guaranteed.

  -- 1. A job accepted by the function that predates 0023 is never published or leased.
  g := public.enqueue_metered_generation(c,'openai','{}',null,null,'j-legacy',u,'pose',array[c],null,false);
  update public.job_outbox set created_at = now() - interval '1 hour' where generation_id = g;
  select count(*) into n from public.claim_generation_publish(null, 20);
  if n <> 0 then raise exception 'legacy pending published in a batch'; end if;
  select count(*) into n from public.claim_generation_publish(g);
  if n <> 0 or (select mode from public.job_outbox where generation_id = g) is not null then raise exception 'legacy pending published'; end if;
  -- A job claimed by the previous code: a first delivery leaves it alone, a queue retry adopts it.
  update public.generations set status = 'processing' where id = g;
  select * into cl from public.claim_generation_execution(g);
  if cl.outcome <> 'active' then raise exception 'legacy first delivery %', cl.outcome; end if;
  select * into cl from public.claim_generation_execution(g, 960, true);
  if cl.outcome <> 'claimed' or cl.execution_id is null then raise exception 'legacy adopt %', cl.outcome; end if;
  select count(*) into n from public.fail_generation_atomic(g,'fixture',false,cl.execution_id);
  if n <> 1 then raise exception 'legacy end'; end if;

  -- 2. A demo job is armed as demo: not published, and refused as a paid run.
  update public.generation_policy_events set created_at = now() - interval '2 hours' where owner = u;
  g := public.enqueue_generation_for_publish(c,'openai','{}',null,null,'j-demo',u,'pose',array[c],null,true);
  select count(*) into n from public.claim_generation_publish(g);
  if n <> 0 or (select mode from public.job_outbox where generation_id = g) <> 'demo' then raise exception 'demo published'; end if;
  select * into cl from public.claim_generation_execution(g);
  if cl.outcome <> 'blocked' or not exists(select 1 from public.generations where id = g and status = 'queued' and execution_id is null)
    then raise exception 'demo run %', cl.outcome; end if;
  perform public.fail_generation_atomic(g,'fixture');

  -- 3. Publishing: one lease at a time, same round after an unknown outcome, sent only with the token.
  update public.generation_policy_events set created_at = now() - interval '2 hours' where owner = u;
  g := public.enqueue_generation_for_publish(c,'openai','{}',null,null,'j-std',u,'pose',array[c],null,false);
  g2 := public.enqueue_generation_for_publish(c,'openai','{}',null,null,'j-std',u,'pose',array[c],null,false);
  if g2 <> g or (select count(*) from public.job_outbox where generation_id = g and mode = 'standard' and publish_after is not null) <> 1
    then raise exception 'accept'; end if;
  select * into ob from public.claim_generation_publish(g);
  if ob.publish_round <> 0 or ob.attempts <> 1 or ob.lease_token is null then raise exception 'first publish lease'; end if;
  select count(*) into n from public.claim_generation_publish(g);
  if n <> 0 then raise exception 'double publish lease'; end if;
  select count(*) into n from public.claim_generation_publish(null, 20);
  if n <> 0 then raise exception 'double publish lease in a batch'; end if;
  t := public.retry_generation_publish(ob.outbox_id, gen_random_uuid(), 'queue_unavailable');
  b := public.finish_generation_publish(ob.outbox_id, gen_random_uuid(), 'forged');
  if t <> 'stale' or b then raise exception 'foreign token'; end if;
  t := public.retry_generation_publish(ob.outbox_id, ob.lease_token, 'Queue Unavailable!');
  select count(*) into n from public.claim_generation_publish(g);
  if t <> 'retry' or n <> 0 or (select last_error from public.job_outbox where id = ob.outbox_id) <> 'unknown' then raise exception 'publish backoff'; end if;
  update public.job_outbox set publish_after = now() - interval '1 second' where id = ob.outbox_id;
  select * into ob from public.claim_generation_publish(g);
  if ob.publish_round <> 0 or ob.attempts <> 2 then raise exception 'unknown outcome must keep the round'; end if;
  b := public.finish_generation_publish(ob.outbox_id, ob.lease_token, 'msg-1');
  if not b then raise exception 'sent not recorded'; end if;
  b := public.finish_generation_publish(ob.outbox_id, ob.lease_token, 'msg-1');
  if b or not exists(select 1 from public.job_outbox where id = ob.outbox_id and status = 'sent' and message_id = 'msg-1' and lease_token is null)
    then raise exception 'sent'; end if;
  -- While the delivery window is open neither the publisher nor the reaper touches the waiting job.
  update public.generations set updated_at = now() - interval '21 minutes' where id = g;
  select count(*) into n from public.claim_generation_publish(g);
  if n <> 0 or exists(select 1 from public.generation_reap_candidates() r where r.id = g) then raise exception 'active delivery republished or listed'; end if;
  select count(*) into n from public.fail_generation_atomic(g, null, true);
  if n <> 0 then raise exception 'active delivery reaped'; end if;
  update public.generations set updated_at = now() where id = g;

  -- 4. Execution lease: one owner, a release only before the paid request.
  select * into cl from public.claim_generation_execution(g);
  if cl.outcome <> 'claimed' then raise exception 'claim %', cl.outcome; end if;
  e1 := cl.execution_id;
  select * into cl from public.claim_generation_execution(g);
  if cl.outcome <> 'active' or cl.execution_id is not null then raise exception 'duplicate delivery %', cl.outcome; end if;
  select count(*) into n from public.fail_generation_atomic(g,'stale',false,gen_random_uuid());
  if n <> 0 then raise exception 'foreign failure'; end if;
  select count(*) into n from public.fail_generation_atomic(g,'no attempt');
  if n <> 0 then raise exception 'failure without the execution'; end if;
  b := public.release_generation_execution(g, gen_random_uuid());
  if b then raise exception 'foreign release'; end if;
  b := public.release_generation_execution(g, e1);
  if not b or not exists(select 1 from public.generations where id = g and status = 'queued' and execution_id is null
      and execution_stage is null and execution_expires_at > now()) then raise exception 'release'; end if;
  select * into cl from public.claim_generation_execution(g);
  e2 := cl.execution_id;
  if cl.outcome <> 'claimed' or e2 = e1 or (select attempts from public.generations where id = g) <> 2 then raise exception 'reclaim'; end if;
  b := public.begin_generation_submission(g, e1);
  if b then raise exception 'released execution submitted'; end if;
  b := public.begin_generation_submission(g, e2);
  if not b then raise exception 'submission'; end if;
  b := public.begin_generation_submission(g, e2);
  if b then raise exception 'second submission'; end if;
  b := public.release_generation_execution(g, e2);
  if b then raise exception 'release after submission'; end if;

  -- 5. After the paid request: an ended lease is uncertain, never claimed again.
  update public.generations set execution_expires_at = now() - interval '1 second' where id = g;
  if not exists(select 1 from public.generation_recovery_candidates() r where r.id = g) then raise exception 'recovery candidate'; end if;
  select * into cl from public.claim_generation_execution(g);
  if cl.outcome <> 'uncertain' or cl.execution_id <> e2 then raise exception 'uncertain %', cl.outcome; end if;
  select * into cl from public.claim_generation_execution(g, 960, true, true);
  if cl.outcome <> 'uncertain' or (select execution_id from public.generations where id = g) <> e2 then raise exception 'uncertain sweep'; end if;

  -- 6. Result reservation protects the job; a confirmed storage failure releases it.
  b := public.reserve_generation_result(g, e1, 'c/r.png', out);
  if b then raise exception 'foreign reserve'; end if;
  b := public.reserve_generation_result(g, e2, 'c/r.png', out);
  if not b then raise exception 'reserve'; end if;
  b := public.reserve_generation_result(g, e2, 'c/other.png', out);
  if b then raise exception 'second reserve'; end if;
  select count(*) into n from public.fail_generation_atomic(g,'reserved',false,e2);
  if n <> 0 then raise exception 'reserved job failed'; end if;
  select * into cl from public.claim_generation_execution(g);
  if cl.outcome <> 'active' then raise exception 'reserved lease %', cl.outcome; end if;
  t := public.confirm_generation_result(g, e1, 'c/r.png');
  if t <> 'stale' then raise exception 'foreign confirm'; end if;
  t := public.confirm_generation_result(g, e2, 'c/other.png');
  if t <> 'stale' then raise exception 'confirm of another path'; end if;
  t := public.confirm_generation_result(g, e2, 'c/r.png');
  if t <> 'stored' then raise exception 'confirm'; end if;
  update public.generations set execution_expires_at = now() - interval '1 second', updated_at = now() - interval '151 minutes' where id = g;
  select count(*) into n from public.fail_generation_atomic(g, null, true);
  if n <> 0 then raise exception 'stored result reaped'; end if;
  select * into cl from public.claim_generation_execution(g);
  if cl.outcome <> 'recover' or cl.execution_id <> e2 or cl.result_path <> 'c/r.png' or cl.output->>'sha256' <> 'abc' then raise exception 'recover %', cl.outcome; end if;
  select * into cl from public.claim_generation_execution(g, 960, false, true);
  if cl.outcome <> 'active' then raise exception 'two recoveries %', cl.outcome; end if;
  b := public.release_generation_result(g, e2, 'c/other.png');
  if b then raise exception 'release of another path'; end if;
  b := public.release_generation_result(g, e1, 'c/r.png');
  if b then raise exception 'foreign result release'; end if;
  b := public.release_generation_result(g, e2, 'c/r.png');
  if not b then raise exception 'release result'; end if;
  select count(*) into n from public.fail_generation_atomic(g,'store failed',false,e2);
  if n <> 1 or (select count(*) from public.credit_ledger where ref = g::text and reason = 'refund') <> 1 then raise exception 'end after storage failure'; end if;
  -- A late execution cannot write anything on the ended job.
  b := public.begin_generation_submission(g, e2);
  if b then raise exception 'late submission'; end if;
  b := public.reserve_generation_result(g, e2, 'c/late.png', out);
  if b then raise exception 'late reserve'; end if;
  t := public.confirm_generation_result(g, e2, 'c/r.png');
  if t <> 'stale' then raise exception 'late confirm'; end if;
  b := public.release_generation_execution(g, e2);
  if b then raise exception 'late release'; end if;
  select * into cl from public.claim_generation_execution(g);
  select count(*) into n from public.claim_generation_publish(g);
  if cl.outcome <> 'finished' or n <> 0 then raise exception 'ended job'; end if;

  -- 7. Completion, then a late confirm and a late delivery.
  update public.generation_policy_events set created_at = now() - interval '2 hours' where owner = u;
  done_g := public.enqueue_generation_for_publish(c,'openai','{}',null,null,'j-done',u,'pose',array[c],null,false);
  select * into cl from public.claim_generation_execution(done_g);
  e1 := cl.execution_id;
  b := public.begin_generation_submission(done_g, e1);
  if not b then raise exception 'store: submission'; end if;
  b := public.reserve_generation_result(done_g, e1, 'c/d.png', out);
  if not b then raise exception 'store: reserve'; end if;
  t := public.confirm_generation_result(done_g, e1, 'c/d.png');
  if t <> 'stored' then raise exception 'store: confirm'; end if;
  update public.generations set status = 'done', result_path = 'c/d.png' where id = done_g and status in ('queued','processing');
  t := public.confirm_generation_result(done_g, e1, 'c/d.png');
  if t <> 'done' then raise exception 'confirm after done'; end if;
  t := public.confirm_generation_result(done_g, e1, 'c/x.png');
  if t <> 'stale' then raise exception 'other path after done'; end if;
  b := public.release_generation_result(done_g, e1, 'c/d.png');
  if b then raise exception 'release after done'; end if;
  select * into cl from public.claim_generation_execution(done_g);
  if cl.outcome <> 'finished' or exists(select 1 from public.credit_ledger where ref = done_g::text and reason = 'refund') then raise exception 'done job'; end if;

  -- 8. Quality retry is armed in its own mode; delivery window end starts the next round.
  g := public.enqueue_quality_retry_for_publish(u, done_g, 'j-retry', false);
  if (select mode from public.job_outbox where generation_id = g) <> 'quality_retry' then raise exception 'retry mode'; end if;
  select * into ob from public.claim_generation_publish(null, 20);
  if ob.generation_id <> g then raise exception 'retry publish lease'; end if;
  b := public.finish_generation_publish(ob.outbox_id, ob.lease_token, 'msg-2', 300);
  if not b then raise exception 'retry publish'; end if;
  -- 9. Failure callback: recorded once, ends the window, refunds nothing; unknown ids are kept.
  t := public.record_generation_delivery_failure('msg-2', 'dlq-1');
  if t <> 'matched' then raise exception 'delivery failure %', t; end if;
  t := public.record_generation_delivery_failure('msg-2', 'dlq-1');
  if t <> 'duplicate' then raise exception 'duplicate delivery failure %', t; end if;
  t := public.record_generation_delivery_failure('msg-unknown');
  if t <> 'unknown' then raise exception 'unknown delivery failure %', t; end if;
  if (select seen_count from public.job_delivery_failures where message_id = 'msg-2') <> 2
    or not exists(select 1 from public.job_delivery_failures where message_id = 'msg-unknown' and outbox_id is null)
    or not exists(select 1 from public.generations where id = g and status = 'queued' and execution_expires_at <= now())
    or exists(select 1 from public.credit_ledger where ref = g::text and reason = 'refund') then raise exception 'delivery failure state'; end if;
  select * into ob from public.claim_generation_publish(g);
  if ob.publish_round <> 1 or ob.attempts <> 2 then raise exception 'next round'; end if;
  b := public.finish_generation_publish(ob.outbox_id, ob.lease_token, 'msg-3', 300);
  if not b then raise exception 'next round sent'; end if;

  -- 10. An execution that never submitted and whose lease ended goes back to queued for the publisher.
  select * into cl from public.claim_generation_execution(g);
  e1 := cl.execution_id;
  update public.generations set execution_expires_at = now() - interval '1 second' where id = g;
  select * into cl from public.claim_generation_execution(g, 960, false, true);
  if cl.outcome <> 'released' or not exists(select 1 from public.generations where id = g and status = 'queued' and execution_id is null)
    then raise exception 'sweep release %', cl.outcome; end if;
  select * into cl from public.claim_generation_execution(g, 960, false, true);
  if cl.outcome <> 'queued' then raise exception 'sweep on waiting job %', cl.outcome; end if;
  b := public.begin_generation_submission(g, e1);
  if b then raise exception 'released execution submitted after the sweep'; end if;

  -- 11. Publish attempts are bounded; the caller then ends the job through 0022.
  update public.job_outbox set attempts = 5, delivery_expires_at = now() - interval '1 second' where generation_id = g;
  select * into ob from public.claim_generation_publish(g);
  if ob.attempts <> 6 then raise exception 'last publish lease'; end if;
  t := public.retry_generation_publish(ob.outbox_id, ob.lease_token, 'queue_unavailable');
  select count(*) into n from public.claim_generation_publish(g);
  if t <> 'exhausted' or n <> 0 or (select status from public.job_outbox where id = ob.outbox_id) <> 'failed' then raise exception 'exhausted'; end if;
  audit := public.generation_delivery_audit();
  if (audit->>'publish_exhausted')::int <> 1 or (audit->>'unknown_delivery_failures')::int <> 1
    or (audit->>'legacy_pending')::int <> 1 then raise exception 'audit %', audit; end if;
  select count(*) into n from public.fail_generation_atomic(g,'publish exhausted');
  if n <> 1 then raise exception 'end after exhaustion'; end if;
  raise notice 'VERIFY_OK';
end $$;
rollback;
