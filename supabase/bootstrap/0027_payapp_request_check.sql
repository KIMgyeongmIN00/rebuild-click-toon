-- PayApp asks before it lets a payment go ahead (pay_state 1). Check the order then, keep
-- every verified notice for tracing, and let the operator find an order from any of its ids.
-- Money that arrives after the member left is recorded for a person to review, never
-- refunded automatically. Requires 0025, 0026.
begin;

create table public.payapp_notices (
  id bigint generated always as identity primary key,
  order_id text not null,
  mul_no text not null,
  orig_mul_no text,
  pay_state text not null,
  price integer not null default 0,
  outcome text not null,
  times integer not null default 1,
  created_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  unique (order_id, mul_no, pay_state, price)
);
create index payapp_notices_mul_no_idx on public.payapp_notices(mul_no);
alter table public.payapp_notices enable row level security;
revoke all on public.payapp_notices from public, anon, authenticated, service_role;
grant select on public.payapp_notices to service_role;

-- PayApp repeats a notice up to ten times; repeats only move the counter and the outcome.
create function public.record_payapp_notice(p_order_id text, p_mul_no text, p_orig_mul_no text, p_state text, p_price integer, p_outcome text)
returns void language sql security definer set search_path = '' as $$
  insert into public.payapp_notices as n (order_id, mul_no, orig_mul_no, pay_state, price, outcome)
    values (p_order_id, p_mul_no, p_orig_mul_no, p_state, coalesce(p_price, 0), left(p_outcome, 200))
    on conflict (order_id, mul_no, pay_state, price) do update
      set times = n.times + 1, outcome = excluded.outcome, last_at = pg_catalog.now();
$$;

-- Checks and records in one transaction under the order's lock, so begin_payapp_reopen either
-- sees this request (and cancels it) or closes the order first (and this request is refused).
create function public.check_payapp_request(p_order_id text, p_price integer, p_mul_no text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_order public.payment_orders%rowtype; v_result text;
begin
  select * into v_order from public.payment_orders where order_id = p_order_id and provider = 'payapp' for update;
  v_result := case
    when not found then 'ORDER_NOT_FOUND'
    when v_order.user_id is null then 'ACCOUNT_DELETED'
    when v_order.status <> 'pending' then 'ORDER_NOT_PENDING'
    when v_order.fail_code = 'REOPENING' then 'ORDER_REPLACED'
    when v_order.amount is distinct from p_price then 'PRICE_MISMATCH'
    when exists (select 1 from public.user_plans where user_id = v_order.user_id and plan_id = 'admin') then 'ADMIN_PLAN_ACTIVE'
    when public.active_paid_order(v_order.user_id) is not null then 'PLAN_ACTIVE'
    else 'ok' end;
  perform public.record_payapp_notice(p_order_id, p_mul_no, null, '1', p_price, v_result);
  return v_result;
end $$;

-- Reopening the payment window replaces the order. begin: take no new request on the old order
-- and list the PayApp requests still open on it. The caller cancels them at PayApp, and only
-- then calls finish. Until finish the order stays pending, so a payment that was already
-- approved still completes and grants as usual.
create function public.begin_payapp_reopen(p_owner uuid, p_order_id text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_order public.payment_orders%rowtype;
begin
  select * into v_order from public.payment_orders
    where order_id = p_order_id and provider = 'payapp' and user_id = p_owner for update;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;
  if v_order.status = 'pending' then
    update public.payment_orders set fail_code = 'REOPENING', updated_at = pg_catalog.now() where order_id = p_order_id;
  end if;
  return pg_catalog.jsonb_build_object('status', v_order.status, 'mulNos', case when v_order.status <> 'pending' then '[]'::jsonb else
    coalesce((select pg_catalog.jsonb_agg(distinct n.mul_no) from public.payapp_notices n
      where n.order_id = p_order_id and ((n.pay_state = '1' and n.outcome = 'ok') or n.pay_state = '10')
        and not exists (select 1 from public.payapp_notices c where c.order_id = n.order_id and c.mul_no = n.mul_no
          and c.pay_state in ('8','9','16','31','32','64'))), '[]'::jsonb) end);
end $$;

create function public.finish_payapp_reopen(p_owner uuid, p_order_id text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_status text;
begin
  select status into v_status from public.payment_orders
    where order_id = p_order_id and provider = 'payapp' and user_id = p_owner for update;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;
  if v_status = 'pending' then
    update public.payment_orders set status = 'canceled', fail_code = 'REOPENED',
      fail_message = '결제창을 다시 열어 새 주문으로 바꿨습니다.', updated_at = pg_catalog.now() where order_id = p_order_id;
    return 'canceled';
  end if;
  return v_status;
end $$;

-- Same as 0025, plus: a payment that finishes after the member left is kept with its transaction.
create or replace function public.complete_payapp_order(p_order_id text, p_mul_no text, p_price integer, p_pay_type text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_order public.payment_orders%rowtype; v_active text;
begin
  select * into v_order from public.payment_orders where order_id = p_order_id and provider = 'payapp' for update;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_order.user_id::text, 0));
  if v_order.amount is distinct from p_price then raise exception 'PRICE_MISMATCH'; end if;
  if v_order.status = 'paid' then
    if v_order.payment_key is distinct from p_mul_no then raise exception 'ORDER_ALREADY_PAID_OTHER'; end if;
    return 'already_paid';
  end if;
  if v_order.status = 'failed' and v_order.fail_code = 'PLAN_ALREADY_ACTIVE' then
    if v_order.payment_key is distinct from p_mul_no then raise exception 'ORDER_ALREADY_PAID_OTHER'; end if;
    -- The first transition already handed off the cancellation. Do not send a
    -- second provider request if its result is uncertain. Reconcile failed rows.
    return 'refund_pending';
  end if;
  if v_order.status = 'failed' and v_order.fail_code = 'ACCOUNT_DELETED' then
    if v_order.payment_key is distinct from p_mul_no then raise exception 'ORDER_ALREADY_PAID_OTHER'; end if;
    return 'account_deleted';
  end if;
  if v_order.status <> 'pending' then raise exception 'ORDER_NOT_PENDING'; end if;
  if v_order.user_id is null then
    update public.payment_orders set status = 'failed', payment_key = p_mul_no, method = p_pay_type, approved_at = pg_catalog.now(),
      fail_code = 'ACCOUNT_DELETED', fail_message = '탈퇴한 뒤 결제가 완료되어 확인이 필요합니다.', updated_at = pg_catalog.now()
      where order_id = p_order_id;
    return 'account_deleted';
  end if;
  v_active := public.active_paid_order(v_order.user_id);
  if (v_active is not null and v_active <> p_order_id)
    or exists (select 1 from public.user_plans where user_id = v_order.user_id and plan_id = 'admin') then
    update public.payment_orders set status = 'failed', payment_key = p_mul_no, method = p_pay_type,
      fail_code = 'PLAN_ALREADY_ACTIVE', fail_message = '이용 중인 플랜이 있어 결제를 취소합니다.', updated_at = pg_catalog.now()
      where order_id = p_order_id;
    return 'needs_refund';
  end if;
  perform public.expire_paid_credits(v_order.user_id);
  update public.payment_orders set status = 'paid', payment_key = p_mul_no, method = p_pay_type, fail_code = null,
    approved_at = pg_catalog.now(), updated_at = pg_catalog.now() where order_id = p_order_id;
  perform public.activate_paid_plan(v_order.user_id, p_order_id);
  return 'paid';
end $$;

-- Exact matches only: order id, PayApp transaction, current or former user id, nickname.
create function public.find_payapp_orders(p_query text) returns setof public.payment_orders
language sql stable security definer set search_path = '' as $$
  with q as (select pg_catalog.btrim(p_query) as v),
  members as (
    select c.user_id from public.creator_profiles c, q where lower(c.nickname) = lower(q.v)
    union select w.user_id from public.withdrawn_accounts w, q where lower(w.nickname) = lower(q.v)
  )
  select o.* from public.payment_orders o, q
  where o.provider = 'payapp' and q.v <> '' and (
    o.order_id = q.v or o.payment_key = q.v
    or o.user_id::text = lower(q.v) or o.former_user_id::text = lower(q.v)
    or o.order_id in (select n.order_id from public.payapp_notices n where n.mul_no = q.v or n.orig_mul_no = q.v)
    or o.user_id in (select user_id from members) or o.former_user_id in (select user_id from members))
  order by o.created_at desc limit 50;
$$;

-- What the operator compares with a customer's request before choosing an amount.
create function public.payapp_order_detail(p_order_id text) returns jsonb
language sql stable security definer set search_path = '' as $$
  with o as (select *, coalesce(user_id, former_user_id) as member from public.payment_orders where order_id = p_order_id and provider = 'payapp'),
  debits as (select l.ref, l.delta from public.credit_ledger l where l.reason = 'generation' and l.generation_order_id = p_order_id),
  used as (
    select -coalesce(sum(d.delta), 0) - coalesce((select sum(r.delta) from public.credit_ledger r
      where r.reason = 'refund' and r.ref in (select ref from debits)), 0) as credits from debits d
  )
  select pg_catalog.jsonb_build_object(
    'member', o.member, 'withdrawnAt', o.account_deleted_at,
    'nickname', coalesce((select c.nickname from public.creator_profiles c where c.user_id = o.member),
      (select w.nickname from public.withdrawn_accounts w where w.user_id = o.member)),
    'granted', coalesce((select l.delta from public.credit_ledger l where l.reason = 'topup' and l.ref = 'plan:' || o.order_id), 0),
    'used', (select credits from used),
    'notices', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('mulNo', n.mul_no, 'origMulNo', n.orig_mul_no,
      'state', n.pay_state, 'price', n.price, 'outcome', n.outcome, 'times', n.times, 'at', n.created_at) order by n.id)
      from public.payapp_notices n where n.order_id = o.order_id), '[]'::jsonb))
  from o;
$$;

revoke all on function public.record_payapp_notice(text,text,text,text,integer,text), public.check_payapp_request(text,integer,text),
  public.begin_payapp_reopen(uuid,text), public.finish_payapp_reopen(uuid,text),
  public.find_payapp_orders(text), public.payapp_order_detail(text) from public, anon, authenticated;
grant execute on function public.record_payapp_notice(text,text,text,text,integer,text), public.check_payapp_request(text,integer,text),
  public.begin_payapp_reopen(uuid,text), public.finish_payapp_reopen(uuid,text),
  public.find_payapp_orders(text), public.payapp_order_detail(text) to service_role;

commit;
