-- Run after 0007. Everything is rolled back; no PayApp call is made.
begin;
insert into auth.users(id) values ('f1000000-0000-4000-8000-000000000071');
insert into public.characters(id,owner,name,ref_path) values
  ('f2000000-0000-4000-8000-000000000071','f1000000-0000-4000-8000-000000000071','paid fixture','fixture');
do $$
declare member uuid := 'f1000000-0000-4000-8000-000000000071'; member_char uuid := 'f2000000-0000-4000-8000-000000000071';
  generation uuid; result text; quote jsonb; i integer;
begin
  insert into public.payment_orders(order_id, user_id, pack_id, amount, credits, status, provider)
    values ('pa_v7_1', member, 'basic', 39000, 1000, 'pending', 'payapp'), ('pa_v7_2', member, 'pro', 79000, 2400, 'pending', 'payapp');
  if public.complete_payapp_order('pa_v7_1', '7001', 39000, 'card') <> 'paid' then raise exception 'first pass'; end if;
  if (public.credit_status(member)->>'paid')::int <> 1000 then raise exception 'credits not granted'; end if;

  -- Unused within 7 days: full refund.
  quote := public.payapp_refund_quote('pa_v7_1');
  if (quote->>'refund')::int <> 39000 or not (quote->>'withinWithdrawal')::boolean then raise exception 'full quote %', quote; end if;

  -- A second pass while one is active is refused and flagged for a refund.
  if public.complete_payapp_order('pa_v7_2', '7002', 79000, 'card') <> 'needs_refund' then raise exception 'second pass accepted'; end if;
  if (select status || ':' || fail_code from public.payment_orders where order_id = 'pa_v7_2') <> 'failed:PLAN_ALREADY_ACTIVE' then raise exception 'second pass not flagged'; end if;
  if public.effective_plan_id(member) <> 'basic' or (public.credit_status(member)->>'paid')::int <> 1000 then raise exception 'second pass changed plan'; end if;

  -- Spend the 10 free credits and 250 paid ones; the quote follows the remaining credits.
  for i in 1..10 loop
    generation := public.enqueue_metered_generation(member_char,'google','{}',null,null,'v7-free-' || i,member,'pose',array[member_char],null,false);
    update public.generations set status = 'done' where id = generation;
    update public.generation_policy_events set created_at = now() - interval '2 hours' where owner = member;
  end loop;
  generation := public.enqueue_metered_generation(member_char,'google','{}',null,null,'v7-paid',member,'pose',array[member_char],null,false);
  update public.generations set status = 'done' where id = generation;
  if (select bucket from public.credit_ledger where reason = 'generation' and ref = generation::text) <> 'paid' then raise exception 'paid not used'; end if;
  update public.wallets set balance = 750 where user_id = member;
  quote := public.payapp_refund_quote('pa_v7_1');
  if (quote->>'refund')::int <> 29250 or (quote->>'used')::int <> 250 then raise exception 'partial quote %', quote; end if;

  -- The pass ends: paid credits read 0 and are written off at the next charge.
  update public.user_plans set current_period_end = now() - interval '1 second' where user_id = member;
  if (public.credit_status(member)->>'paid')::int <> 0 then raise exception 'expired credits shown'; end if;
  i := public.expire_paid_credits(member); if i <> 750 or (select balance from public.wallets where user_id = member) <> 0 then raise exception 'not expired % %', i, (select balance from public.wallets where user_id = member); end if;
  if (public.payapp_refund_quote('pa_v7_1')->>'refund')::int <> 0 then raise exception 'expired pass refundable'; end if;

  -- A new pass after the old one; cancelling it takes back the plan and its credits.
  update public.payment_orders set status = 'pending', fail_code = null, payment_key = null where order_id = 'pa_v7_2';
  if public.complete_payapp_order('pa_v7_2', '7002', 79000, 'card') <> 'paid' then raise exception 'new pass'; end if;
  if public.effective_plan_id(member) <> 'pro' or (public.credit_status(member)->>'paid')::int <> 2400 then raise exception 'pro not active'; end if;
  result := public.cancel_payapp_order('pa_v7_2', '7002', 'refund');
  if result <> 'paid_canceled' or public.effective_plan_id(member) <> 'free'
     or (select balance from public.wallets where user_id = member) <> 0
     or not exists (select 1 from public.credit_ledger where reason = 'revoke' and ref = 'revoke:pa_v7_2') then raise exception 'revoke failed %', result; end if;
  if public.cancel_payapp_order('pa_v7_2', '7002', 'refund') <> 'already_canceled' then raise exception 'cancel twice'; end if;
  raise notice 'VERIFY_OK';
end $$;
rollback;
