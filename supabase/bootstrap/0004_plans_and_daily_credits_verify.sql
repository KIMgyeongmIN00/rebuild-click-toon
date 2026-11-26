-- Run after 0004 and before 0005. 0005 replaces the 24h refill rule; use 0005_free_credit_stack_verify.sql after it.
-- All fixtures and requests are rolled back; no provider call is made.
begin;
insert into auth.users(id) values ('f1000000-0000-4000-8000-000000000041'), ('f1000000-0000-4000-8000-000000000042');
insert into public.characters(id,owner,name,ref_path) values
  ('f2000000-0000-4000-8000-000000000041','f1000000-0000-4000-8000-000000000041','credit fixture','fixture'),
  ('f2000000-0000-4000-8000-000000000042','f1000000-0000-4000-8000-000000000042','admin fixture','fixture');
do $$
declare member uuid := 'f1000000-0000-4000-8000-000000000041'; admin uuid := 'f1000000-0000-4000-8000-000000000042';
  member_char uuid := 'f2000000-0000-4000-8000-000000000041'; admin_char uuid := 'f2000000-0000-4000-8000-000000000042';
  generation uuid; first_generation uuid; rejected text; i integer; status jsonb;
begin
  -- Privileges: the app can read plans but cannot write them or grant admin.
  if has_table_privilege('service_role','public.user_plans','insert') or has_table_privilege('service_role','public.user_plans','update')
     or has_table_privilege('service_role','public.plans','update') then raise exception 'service_role can write plans'; end if;
  if has_function_privilege('service_role','public.grant_admin_plan(uuid)','execute')
     or has_function_privilege('service_role','public.charge_generation_credit(uuid,uuid,text)','execute') then raise exception 'service_role can grant admin or charge directly'; end if;
  if has_function_privilege('authenticated','public.credit_status(uuid)','execute')
     or has_function_privilege('authenticated','public.activate_paid_plan(uuid,text)','execute')
     or has_function_privilege('anon','public.enqueue_metered_generation(uuid,text,jsonb,text,text,text,uuid,text,uuid[],jsonb,boolean)','execute') then raise exception 'client role privilege violation'; end if;

  -- Signup gives the free plan with 10 credits available.
  if public.effective_plan_id(member) <> 'free' then raise exception 'new member is not free'; end if;
  status := public.credit_status(member);
  if (status->>'free')::int <> 10 or (status->>'paid')::int <> 0 or (status->>'unlimited')::boolean then raise exception 'initial status %', status; end if;

  -- Ten generations succeed (hourly window moved back each time), the eleventh is rejected.
  for i in 1..10 loop
    generation := public.enqueue_metered_generation(member_char,'google','{}',null,null,'credit-' || i,member,case when i = 2 then 'concept' else 'pose' end,array[member_char],null,false);
    if i = 1 then first_generation := generation; end if;
    update public.generations set status = 'done' where id = generation;
    update public.generation_policy_events set created_at = now() - interval '2 hours' where owner = member;
  end loop;
  if (select free_balance from public.wallets where user_id = member) <> 0 then raise exception 'free balance not spent'; end if;
  if (select count(*) from public.credit_ledger where user_id = member and reason = 'generation' and bucket = 'free') <> 10 then raise exception 'ledger rows missing'; end if;
  rejected := null;
  begin perform public.enqueue_metered_generation(member_char,'google','{}',null,null,'credit-11',member,'pose',array[member_char],null,false);
  exception when others then rejected := sqlerrm; end;
  if rejected is distinct from 'INSUFFICIENT_CREDITS' then raise exception 'eleventh generation: %', rejected; end if;
  if exists (select 1 from public.generations where owner = member and idempotency_key = 'credit-11') then raise exception 'rejected job persisted'; end if;

  -- Same idempotency key returns the existing job without charging again.
  if public.enqueue_metered_generation(member_char,'google','{}',null,null,'credit-1',member,'pose',array[member_char],null,false) <> first_generation then raise exception 'idempotent replay changed'; end if;

  -- A failed job is refunded to the free bucket once.
  perform public.credit_refund(first_generation);
  perform public.credit_refund(first_generation);
  if (select free_balance from public.wallets where user_id = member) <> 1 then raise exception 'free refund wrong'; end if;

  -- Demo requests are not charged; quality retries are not charged.
  generation := public.enqueue_metered_generation(member_char,'google','{}',null,null,'demo-1',member,'pose',array[member_char],null,true);
  if exists (select 1 from public.credit_ledger where ref = generation::text) then raise exception 'demo charged'; end if;
  update public.generations set status = 'done' where id = generation;
  generation := public.enqueue_quality_retry(member, first_generation, 'retry-1');
  if exists (select 1 from public.credit_ledger where ref = generation::text) then raise exception 'retry charged'; end if;
  update public.generations set status = 'done' where id = generation;
  update public.generation_policy_events set created_at = now() - interval '2 hours' where owner = member;

  -- After 24 hours the free credits are refilled to 10, not accumulated.
  update public.wallets set free_refilled_at = now() - interval '25 hours' where user_id = member;
  status := public.credit_status(member);
  if (status->>'free')::int <> 10 or status->>'freeRefillAt' is not null then raise exception 'due refill status %', status; end if;
  generation := public.enqueue_metered_generation(member_char,'google','{}',null,null,'credit-refill',member,'pose',array[member_char],null,false);
  if (select free_balance from public.wallets where user_id = member) <> 9 then raise exception 'refill wrong'; end if;
  if (select delta from public.credit_ledger where reason = 'free_refill' and ref = 'free:' || generation::text) <> 9
     or (select count(*) from public.credit_ledger where user_id = member and reason = 'free_refill') <> 2 then raise exception 'refill ledger wrong'; end if;
  if (public.credit_status(member)->>'freeRefillAt') is null then raise exception 'next refill missing'; end if;
  update public.generations set status = 'done' where id = generation;

  -- Paid plans need a paid order for that plan; admin needs the developer path.
  rejected := null;
  begin insert into public.user_plans(user_id, plan_id, source, current_period_end) values (member, 'basic', 'developer', now() + interval '1 month')
    on conflict (user_id) do update set plan_id = 'basic', source = 'developer', current_period_end = excluded.current_period_end;
  exception when others then rejected := sqlerrm; end;
  if rejected is distinct from 'PLAN_PAYMENT_REQUIRED' then raise exception 'paid plan without payment: %', rejected; end if;
  rejected := null;
  begin update public.user_plans set plan_id = 'admin', source = 'payment' where user_id = member;
  exception when others then rejected := sqlerrm; end;
  if rejected is distinct from 'ADMIN_PLAN_DEVELOPER_ONLY' then raise exception 'admin via payment: %', rejected; end if;
  rejected := null;
  insert into public.payment_orders(order_id, user_id, pack_id, amount, credits, status) values ('verify-order-pending', member, 'basic', 39000, 0, 'pending');
  begin perform public.activate_paid_plan(member, 'verify-order-pending'); exception when others then rejected := sqlerrm; end;
  if rejected is distinct from 'PLAN_PAYMENT_REQUIRED' then raise exception 'pending order activated: %', rejected; end if;
  insert into public.payment_orders(order_id, user_id, pack_id, amount, credits, status) values ('verify-order-cheap', member, 'pro', 39000, 0, 'paid');
  rejected := null;
  begin perform public.activate_paid_plan(member, 'verify-order-cheap'); exception when others then rejected := sqlerrm; end;
  if rejected is distinct from 'PLAN_PAYMENT_MISMATCH' then raise exception 'underpaid order activated: %', rejected; end if;
  insert into public.payment_orders(order_id, user_id, pack_id, amount, credits, status) values ('verify-order-paid', member, 'basic', 39000, 0, 'paid');
  perform public.activate_paid_plan(member, 'verify-order-paid');
  perform public.activate_paid_plan(member, 'verify-order-paid');
  if public.effective_plan_id(member) <> 'basic' or (select balance from public.wallets where user_id = member) <> 1000 then raise exception 'paid activation wrong'; end if;
  update public.user_plans set current_period_end = now() - interval '1 second' where user_id = member;
  if public.effective_plan_id(member) <> 'free' then raise exception 'expired plan still active'; end if;

  -- Admin: unlimited, no charge and no hourly limit.
  perform public.grant_admin_plan(admin);
  if not public.is_hourly_test_exempt(admin) or not (public.credit_status(admin)->>'unlimited')::boolean then raise exception 'admin not exempt'; end if;
  for i in 1..12 loop
    generation := public.enqueue_metered_generation(admin_char,'google','{}',null,null,'admin-' || i,admin,'pose',array[admin_char],null,false);
    update public.generations set status = 'failed' where id = generation;
  end loop;
  if exists (select 1 from public.credit_ledger where user_id = admin) then raise exception 'admin charged'; end if;
  perform public.revoke_admin_plan(admin);
  if public.effective_plan_id(admin) <> 'free' or public.is_hourly_test_exempt(admin) then raise exception 'admin revoke failed'; end if;
end $$;
rollback;
