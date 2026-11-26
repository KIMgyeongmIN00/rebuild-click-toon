-- Run after 0006. Everything is rolled back; no PayApp call is made.
begin;
insert into auth.users(id) values ('f1000000-0000-4000-8000-000000000061');
do $$
declare member uuid := 'f1000000-0000-4000-8000-000000000061'; result text; rejected text;
begin
  if has_function_privilege('authenticated','public.complete_payapp_order(text,text,integer,text)','execute')
     or has_function_privilege('anon','public.cancel_payapp_order(text,text,text)','execute') then raise exception 'client can complete orders'; end if;

  insert into public.payment_orders(order_id, user_id, pack_id, amount, credits, status, provider)
    values ('pa_verify_1', member, 'basic', 39000, 1000, 'pending', 'payapp');
  -- Wrong price is rejected and leaves the order pending.
  begin perform public.complete_payapp_order('pa_verify_1', '900001', 1000, 'card'); exception when others then rejected := sqlerrm; end;
  if rejected is distinct from 'PRICE_MISMATCH' then raise exception 'price check: %', rejected; end if;

  result := public.complete_payapp_order('pa_verify_1', '900001', 39000, 'card');
  if result <> 'paid' then raise exception 'first completion %', result; end if;
  if public.effective_plan_id(member) <> 'basic' or (select balance from public.wallets where user_id = member) <> 1000 then raise exception 'plan not active'; end if;
  -- PayApp retries the feedback: no second grant.
  if public.complete_payapp_order('pa_verify_1', '900001', 39000, 'card') <> 'already_paid'
     or (select balance from public.wallets where user_id = member) <> 1000 then raise exception 'retry granted twice'; end if;
  rejected := null;
  begin perform public.complete_payapp_order('pa_verify_1', '900002', 39000, 'card'); exception when others then rejected := sqlerrm; end;
  if rejected is distinct from 'ORDER_ALREADY_PAID_OTHER' then raise exception 'other payment: %', rejected; end if;

  -- Cancels.
  insert into public.payment_orders(order_id, user_id, pack_id, amount, credits, status, provider)
    values ('pa_verify_2', member, 'pro', 79000, 2400, 'pending', 'payapp');
  if public.cancel_payapp_order('pa_verify_2', '900003', 'request canceled') <> 'canceled' then raise exception 'cancel pending'; end if;
  rejected := null;
  begin perform public.complete_payapp_order('pa_verify_2', '900003', 79000, 'card'); exception when others then rejected := sqlerrm; end;
  if rejected is distinct from 'ORDER_NOT_PENDING' then raise exception 'canceled completed: %', rejected; end if;
  if public.cancel_payapp_order('pa_verify_1', '900001', 'approval canceled') <> 'paid_canceled' then raise exception 'cancel paid'; end if;
  raise notice 'VERIFY_OK';
end $$;
rollback;
