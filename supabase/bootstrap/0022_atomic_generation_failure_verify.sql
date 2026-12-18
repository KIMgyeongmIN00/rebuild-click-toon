-- Synthetic transaction only. The nested exception block simulates a fault after status update.
begin;
insert into auth.users(id) values ('f1000000-0000-4000-8000-000000002201');
insert into public.characters(id,owner,name,ref_path) values
  ('f2000000-0000-4000-8000-000000002201','f1000000-0000-4000-8000-000000002201','fixture','fixture');

create function pg_temp.interrupt_refund() returns trigger language plpgsql as $$
begin
  if new.reason = 'refund' and new.user_id = 'f1000000-0000-4000-8000-000000002201' then
    if not exists (select 1 from public.generations where id=new.ref::uuid and status='failed') then
      raise exception 'fault was not injected after status update';
    end if;
    raise exception 'simulated interruption';
  end if;
  return new;
end $$;

do $$
declare
  u uuid := 'f1000000-0000-4000-8000-000000002201';
  c uuid := 'f2000000-0000-4000-8000-000000002201';
  g uuid;
  attempt uuid := gen_random_uuid();
  rpc text;
  before_missing bigint;
begin
  foreach rpc in array array['public.fail_generation_atomic(uuid,text,boolean,uuid)', 'public.generation_reap_candidates()', 'public.generation_refund_audit()'] loop
    if has_function_privilege('anon',rpc,'execute') or has_function_privilege('authenticated',rpc,'execute')
        or not has_function_privilege('service_role',rpc,'execute') then raise exception 'permissions %',rpc; end if;
  end loop;

  g := public.enqueue_metered_generation(c,'openai','{}',null,null,'b-free',u,'pose',array[c],null,false);
  if (public.credit_status(u)->>'free')::int <> 9 then raise exception 'free debit'; end if;
  perform public.fail_generation_atomic(g,'early',true);
  if not exists(select 1 from public.generations where id=g and status='queued') then raise exception 'early reap'; end if;
  update public.generations set updated_at=now()-interval '21 minutes' where id=g;
  if not exists(select 1 from public.generation_reap_candidates() where id=g) then raise exception 'missing queued candidate'; end if;
  update public.generations set status='processing' where id=g;
  perform public.fail_generation_atomic(g,'stale candidate',true);
  if not exists(select 1 from public.generations where id=g and status='processing') then raise exception 'recheck status'; end if;
  update public.generations set updated_at=now()-interval '151 minutes', execution_id=attempt, execution_expires_at=now()+interval '1 minute' where id=g;
  perform public.fail_generation_atomic(g,'active',true);
  perform public.fail_generation_atomic(g,'old attempt',false,gen_random_uuid());
  if not exists(select 1 from public.generations where id=g and status='processing') then raise exception 'lease'; end if;
  update public.generations set execution_expires_at=now()-interval '1 minute' where id=g;
  if not exists(select 1 from public.generation_reap_candidates() where id=g) then raise exception 'missing expired candidate'; end if;
  perform public.fail_generation_atomic(g,'timeout',true);
  if (public.credit_status(u)->>'free')::int <> 10 or not exists(
    select 1 from public.credit_ledger where ref=g::text and reason='refund' and bucket='free' and delta=1
  ) then raise exception 'free refund'; end if;
  update public.generations set status='done' where id=g and status in ('queued','processing');
  if found then raise exception 'late completion'; end if;

  g := public.enqueue_metered_generation(c,'openai','{}',null,null,'b-demo',u,'pose',array[c],null,true);
  perform public.fail_generation_atomic(g,'demo');
  if exists(select 1 from public.credit_ledger where ref=g::text) or not exists(
    select 1 from public.generations where id=g and status='failed') then raise exception 'unmetered'; end if;

  insert into public.payment_orders(order_id,user_id,pack_id,amount,credits,status,provider)
    values ('b-pass',u,'basic',39000,1000,'pending','payapp');
  perform public.complete_payapp_order('b-pass','22221',39000,'card');
  g := public.enqueue_metered_generation(c,'openai','{}',null,null,'b-paid',u,'pose',array[c],null,false);
  begin
    create trigger interrupt_refund before insert on public.credit_ledger for each row execute function pg_temp.interrupt_refund();
    perform public.fail_generation_atomic(g,'interrupted');
    raise exception 'did not interrupt';
  exception when raise_exception then
    if sqlerrm <> 'simulated interruption' then raise; end if;
  end;
  if not exists(select 1 from public.generations where id=g and status='queued')
    or (select balance from public.wallets where user_id=u) <> 980
    or exists(select 1 from public.credit_ledger where reason='refund' and ref=g::text) then raise exception 'rollback'; end if;
  begin
    delete from public.wallets where user_id=u;
    perform public.fail_generation_atomic(g,'wallet failure');
    raise exception 'accepted missing wallet';
  exception when raise_exception then
    if sqlerrm <> 'GENERATION_WALLET_MISSING' then raise; end if;
  end;
  begin
    update public.credit_ledger set delta=20 where ref=g::text and reason='generation';
    perform public.fail_generation_atomic(g,'invalid debit');
    raise exception 'accepted invalid debit';
  exception when raise_exception then
    if sqlerrm <> 'GENERATION_LEDGER_MISMATCH' then raise; end if;
  end;
  begin
    update public.credit_ledger set generation_order_id=null where ref=g::text and reason='generation';
    perform public.fail_generation_atomic(g,'unknown pass');
    raise exception 'accepted unknown pass';
  exception when raise_exception then
    if sqlerrm <> 'GENERATION_PASS_REVIEW' then raise; end if;
  end;
  begin
    before_missing := (public.generation_refund_audit()->>'missing')::bigint;
    update public.generations set status='failed' where id=g;
    if exists (select 1 from public.fail_generation_atomic(g,'historic')) or
      (public.generation_refund_audit()->>'missing')::bigint <> before_missing+1
      then raise exception 'historic audit'; end if;
    raise exception 'restore audit fixture';
  exception when raise_exception then
    if sqlerrm <> 'restore audit fixture' then raise; end if;
  end;
  perform public.fail_generation_atomic(g,'retry');
  if exists(select 1 from public.fail_generation_atomic(g,'duplicate'))
    or (select balance from public.wallets where user_id=u) <> 1000
    or (select count(*) from public.credit_ledger where ref=g::text and reason='refund' and delta=20 and bucket='paid') <> 1 then raise exception 'paid retry'; end if;

  update public.generation_policy_events set created_at=now()-interval '2 hours' where owner=u;
  g := public.enqueue_metered_generation(c,'openai','{}',null,null,'b-done',u,'concept',array[c],null,false);
  update public.generations set updated_at=now()-interval '151 minutes',execution_result_path='saved' where id=g;
  perform public.fail_generation_atomic(g,'saved',true);
  update public.generations set result_path='saved',execution_result_path=null where id=g;
  perform public.fail_generation_atomic(g,'result guard');
  update public.generations set status='done' where id=g;
  perform public.fail_generation_atomic(g,'late failure');
  if exists(select 1 from public.credit_ledger where ref=g::text and reason='refund')
    or (select balance from public.wallets where user_id=u) <> 990 then raise exception 'completed refund'; end if;

  g := public.enqueue_metered_generation(c,'openai','{}',null,null,'b-expired',u,'concept',array[c],null,false);
  update public.user_plans set current_period_end=now()-interval '1 minute' where user_id=u;
  insert into public.payment_orders(order_id,user_id,pack_id,amount,credits,status,provider)
    values ('b-next',u,'basic',39000,1000,'pending','payapp');
  perform public.complete_payapp_order('b-next','22222',39000,'card');
  perform public.fail_generation_atomic(g,'prior pass');
  if (select balance from public.wallets where user_id=u) <> 1000
    or not exists(select 1 from public.credit_ledger where reason='expire' and ref='expire:refund:'||g and delta=-10)
    then raise exception 'repurchase'; end if;
  g := public.enqueue_metered_generation(c,'openai','{}',null,null,'b-cancel',u,'pose',array[c],null,false);
  perform public.cancel_payapp_order('b-next','22222','fixture');
  perform public.fail_generation_atomic(g,'cancel');
  if (select balance from public.wallets where user_id=u) <> 0
    or not exists(select 1 from public.credit_ledger where reason='revoke' and ref='revoke:refund:'||g and delta=-20)
    then raise exception 'cancel'; end if;
  delete from auth.users where id=u;
  if exists(select 1 from public.fail_generation_atomic(g,'deleted')) then raise exception 'deleted'; end if;
  raise notice 'VERIFY_OK';
end $$;
rollback;
