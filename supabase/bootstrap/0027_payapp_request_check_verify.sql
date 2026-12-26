-- Run after 0027. Rolled back.
begin;
do $$
declare
  member constant uuid := 'f2700000-0000-4000-8000-000000000001';
  leaver constant uuid := 'f2700000-0000-4000-8000-000000000002';
  first_order constant text := 'pa_00000000000000000000000000002701';
  second_order constant text := 'pa_00000000000000000000000000002702';
  left_order constant text := 'pa_00000000000000000000000000002703';
  reopener constant uuid := 'f2700000-0000-4000-8000-000000000003';
  reopened constant text := 'pa_00000000000000000000000000002704';
  raced constant text := 'pa_00000000000000000000000000002705';
  used constant text := 'f2700000-0000-4000-8000-000000000011';
  detail jsonb;
begin
  insert into auth.users(id) values (member), (leaver);
  insert into public.creator_profiles(user_id, public_id, nickname) values (member, 'f2700f2701', '검증작가27'), (leaver, 'f2700f2702', '떠난작가27');
  insert into public.payment_orders(order_id, user_id, pack_id, amount, credits, status, provider) values
    (first_order, member, 'basic', 39000, 1000, 'pending', 'payapp'), (second_order, member, 'basic', 39000, 1000, 'pending', 'payapp'),
    (left_order, leaver, 'basic', 39000, 1000, 'pending', 'payapp');

  if public.check_payapp_request(first_order, 39000, 'v27-ask') <> 'ok' or public.check_payapp_request(left_order, 39000, 'v27-ask') <> 'ok'
    or public.check_payapp_request(first_order, 38999, 'v27-ask') <> 'PRICE_MISMATCH' or public.check_payapp_request(first_order, null, 'v27-ask') <> 'PRICE_MISMATCH'
    or public.check_payapp_request('pa_none', 39000, 'v27-ask') <> 'ORDER_NOT_FOUND' then raise exception 'request check'; end if;
  perform public.complete_payapp_order(first_order, 'v27-1', 39000, 'card');
  if public.check_payapp_request(first_order, 39000, 'v27-ask') <> 'ORDER_NOT_PENDING' or public.check_payapp_request(second_order, 39000, 'v27-ask') <> 'PLAN_ACTIVE'
  then raise exception 'paid order accepted again'; end if;

  -- Passed the check, left, then the payment finished: traceable, no grant, no refund call.
  perform public.delete_account_v2(leaver, true);
  if public.check_payapp_request(left_order, 39000, 'v27-ask') <> 'ACCOUNT_DELETED' then raise exception 'deleted member may pay'; end if;
  if public.complete_payapp_order(left_order, 'v27-left', 39000, 'card') <> 'account_deleted'
    or public.complete_payapp_order(left_order, 'v27-left', 39000, 'card') <> 'account_deleted' then raise exception 'late payment'; end if;
  if (select count(*) from public.payment_orders where order_id = left_order and status = 'failed' and fail_code = 'ACCOUNT_DELETED'
      and payment_key = 'v27-left' and former_user_id = leaver and approved_at is not null) <> 1
    or exists (select 1 from public.credit_ledger where ref = 'plan:' || left_order) then raise exception 'late payment not traceable'; end if;

  -- A second transaction on a paid order is refused but stays findable.
  perform public.record_payapp_notice(first_order, 'v27-second', null, '4', 39000, 'ORDER_ALREADY_PAID_OTHER');
  perform public.record_payapp_notice(first_order, 'v27-second', null, '4', 39000, 'ORDER_ALREADY_PAID_OTHER');
  if (select times from public.payapp_notices where mul_no = 'v27-second') <> 2 then raise exception 'notice repeats'; end if;
  if (select array_agg(order_id) from public.find_payapp_orders('v27-second')) is distinct from array[first_order]
    or (select array_agg(order_id) from public.find_payapp_orders(' v27-1 ')) is distinct from array[first_order]
    or (select count(*) from public.find_payapp_orders(member::text)) <> 2
    or (select array_agg(order_id) from public.find_payapp_orders(leaver::text)) is distinct from array[left_order]
    or (select array_agg(order_id) from public.find_payapp_orders('떠난작가27')) is distinct from array[left_order]
    or exists (select 1 from public.find_payapp_orders('')) or exists (select 1 from public.find_payapp_orders('%'))
  then raise exception 'search'; end if;

  insert into public.credit_ledger(user_id, delta, reason, ref, bucket) values (member, -20, 'generation', used, 'paid'),
    (member, -20, 'generation', used || 'b', 'paid'), (member, 20, 'refund', used || 'b', 'paid');
  detail := public.payapp_order_detail(first_order);
  if detail->>'granted' <> '1000' or detail->>'used' <> '20' or detail->>'nickname' <> '검증작가27'
    or jsonb_array_length(detail->'notices') < 1 then raise exception 'detail %', detail; end if;
  if public.payapp_order_detail(left_order)->>'nickname' <> '떠난작가27' then raise exception 'former member detail'; end if;

  -- Reopening: the old order takes no new request, lists what is open at PayApp, then closes.
  insert into auth.users(id) values (reopener);
  insert into public.payment_orders(order_id, user_id, pack_id, amount, credits, status, provider) values
    (reopened, reopener, 'basic', 39000, 1000, 'pending', 'payapp'), (raced, reopener, 'basic', 39000, 1000, 'pending', 'payapp');
  if public.check_payapp_request(reopened, 39000, 'v27-r1') <> 'ok' or public.check_payapp_request(reopened, 39000, 'v27-r2') <> 'ok'
  then raise exception 'reopen setup'; end if;
  perform public.record_payapp_notice(reopened, 'v27-r2', null, '8', 39000, 'canceled');
  begin
    perform public.begin_payapp_reopen(member, reopened);
    raise exception 'foreign reopen allowed';
  exception when others then if sqlerrm <> 'ORDER_NOT_FOUND' then raise; end if; end;
  if public.begin_payapp_reopen(reopener, reopened) is distinct from '{"status":"pending","mulNos":["v27-r1"]}'::jsonb
    or public.check_payapp_request(reopened, 39000, 'v27-r3') <> 'ORDER_REPLACED'
    or public.begin_payapp_reopen(reopener, reopened)->'mulNos' is distinct from '["v27-r1"]'::jsonb
    or public.finish_payapp_reopen(reopener, reopened) <> 'canceled' or public.finish_payapp_reopen(reopener, reopened) <> 'canceled'
    or public.cancel_payapp_order(reopened, 'v27-r1', 'notice') <> 'already_canceled' then raise exception 'reopen steps'; end if;
  if (select status || fail_code from public.payment_orders where order_id = reopened) <> 'canceledREOPENED'
  then raise exception 'reopen'; end if;
  -- PayApp refused to cancel because it was already paid: the old order still grants once.
  perform public.check_payapp_request(raced, 39000, 'v27-r4');
  perform public.begin_payapp_reopen(reopener, raced);
  if public.complete_payapp_order(raced, 'v27-r4', 39000, 'card') <> 'paid' or public.finish_payapp_reopen(reopener, raced) <> 'paid'
  then raise exception 'payment refused while reopening'; end if;
  if (select fail_code from public.payment_orders where order_id = raced) is not null
    or public.active_paid_order(reopener) is distinct from raced then raise exception 'payment lost while reopening'; end if;

  if has_function_privilege('authenticated', 'public.find_payapp_orders(text)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.begin_payapp_reopen(uuid,text)', 'EXECUTE')
    or has_function_privilege('anon', 'public.finish_payapp_reopen(uuid,text)', 'EXECUTE')
    or has_function_privilege('anon', 'public.payapp_order_detail(text)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.complete_payapp_order(text,text,integer,text)', 'EXECUTE')
    or has_table_privilege('authenticated', 'public.payapp_notices', 'SELECT')
    or not has_function_privilege('service_role', 'public.check_payapp_request(text,integer,text)', 'EXECUTE')
  then raise exception 'unsafe grants'; end if;
end $$;
select 'VERIFY_OK' as result;
rollback;
