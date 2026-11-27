-- Paid plan rules before PayApp opens (2026-11-27), decided by the representative:
--   1. Credits from a one-month pass expire when the pass ends.
--   2. No second pass while one is active (the app refuses the order; a paid race is refunded).
--   3. A cancelled or refunded payment takes back its plan and the credits it left.
--   4. Refund amount for a partly used pass: price x remaining credits / granted credits
--      (full price within 7 days if nothing was used). Quoted by payapp_refund_quote.

alter table public.credit_ledger drop constraint if exists credit_ledger_reason_check;
alter table public.credit_ledger add constraint credit_ledger_reason_check
  check (reason in ('topup', 'generation', 'refund', 'adjust', 'free_refill', 'expire', 'revoke'));

-- The order whose pass is active now, or null.
create or replace function public.active_paid_order(p_owner uuid) returns text
language sql stable security definer set search_path = '' as $$
  select up.payment_order_id from public.user_plans up join public.plans p on p.id = up.plan_id
  where up.user_id = p_owner and p.kind = 'paid' and up.current_period_end > pg_catalog.now();
$$;

-- Paid credits only live while a pass is active; once it ends they are written off once.
create or replace function public.expire_paid_credits(p_owner uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_balance integer; v_order text;
begin
  if public.active_paid_order(p_owner) is not null then return 0; end if;
  select balance into v_balance from public.wallets where user_id = p_owner for update;
  if coalesce(v_balance, 0) <= 0 then return 0; end if;
  select payment_order_id into v_order from public.user_plans where user_id = p_owner;
  insert into public.credit_ledger(user_id, delta, reason, ref, bucket)
    values (p_owner, -v_balance, 'expire', 'expire:' || coalesce(v_order, 'none') || ':' || pg_catalog.to_char(pg_catalog.now(), 'YYYYMMDDHH24MISSUS'), 'paid');
  update public.wallets set balance = 0, updated_at = pg_catalog.now() where user_id = p_owner;
  return v_balance;
end $$;

-- Same as 0005, plus: expired paid credits are written off before charging.
create or replace function public.charge_generation_credit(p_owner uuid, p_generation uuid, p_plan text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_cost integer := public.generation_credit_cost(); v_free integer; v_wallet public.wallets%rowtype; v_bucket text;
begin
  insert into public.wallets(user_id) values (p_owner) on conflict (user_id) do nothing;
  perform public.expire_paid_credits(p_owner);
  select * into v_wallet from public.wallets where user_id = p_owner for update;
  v_free := public.free_credits_available(p_owner, p_plan);
  if v_free >= v_cost then
    v_bucket := 'free';
    v_free := v_free - v_cost;
  elsif v_wallet.balance >= v_cost then
    update public.wallets set balance = balance - v_cost, updated_at = pg_catalog.now() where user_id = p_owner;
    v_bucket := 'paid';
  else
    raise exception 'INSUFFICIENT_CREDITS';
  end if;
  insert into public.credit_ledger(user_id, delta, reason, ref, bucket) values (p_owner, -v_cost, 'generation', p_generation::text, v_bucket);
  update public.wallets set free_balance = v_free, updated_at = pg_catalog.now() where user_id = p_owner;
end $$;

-- Same shape as 0005; paid credits show 0 once the pass has ended.
create or replace function public.credit_status(p_owner uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  with pl as (select p.* from public.plans p where p.id = public.effective_plan_id(p_owner)),
  u as (select * from public.free_credits_in_use(p_owner)),
  w as (select coalesce(max(balance), 0) as balance from public.wallets where user_id = p_owner)
  select pg_catalog.jsonb_build_object(
    'plan', pg_catalog.jsonb_build_object('id', pl.id, 'name', pl.name, 'kind', pl.kind,
      'dailyFreeCredits', pl.daily_free_credits, 'monthlyCredits', pl.monthly_credits,
      'periodEnd', (select current_period_end from public.user_plans where user_id = p_owner and plan_id = pl.id)),
    'unlimited', pl.kind = 'admin',
    'cost', public.generation_credit_cost(),
    'free', greatest(pl.daily_free_credits - u.in_use, 0),
    'freeRefillAt', case when pl.daily_free_credits > 0 and u.in_use > 0 then u.next_return end,
    'paid', case when public.active_paid_order(p_owner) is not null then w.balance else 0 end)
  from pl, u, w;
$$;

-- Completes a verified PayApp payment. If another pass is already active (two windows paid at
-- once), the order is marked failed with PLAN_ALREADY_ACTIVE and the caller refunds it.
create or replace function public.complete_payapp_order(p_order_id text, p_mul_no text, p_price integer, p_pay_type text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_order public.payment_orders%rowtype; v_active text;
begin
  select * into v_order from public.payment_orders where order_id = p_order_id and provider = 'payapp' for update;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_order.user_id::text, 0));
  if v_order.amount <> p_price then raise exception 'PRICE_MISMATCH'; end if;
  if v_order.status = 'paid' then
    if v_order.payment_key is distinct from p_mul_no then raise exception 'ORDER_ALREADY_PAID_OTHER'; end if;
    return 'already_paid';
  end if;
  if v_order.status = 'failed' and v_order.fail_code = 'PLAN_ALREADY_ACTIVE' then return 'needs_refund'; end if;
  if v_order.status <> 'pending' then raise exception 'ORDER_NOT_PENDING'; end if;
  v_active := public.active_paid_order(v_order.user_id);
  if v_active is not null and v_active <> p_order_id then
    update public.payment_orders set status = 'failed', payment_key = p_mul_no, method = p_pay_type,
      fail_code = 'PLAN_ALREADY_ACTIVE', fail_message = '이용 중인 플랜이 있어 결제를 취소합니다.', updated_at = pg_catalog.now()
      where order_id = p_order_id;
    return 'needs_refund';
  end if;
  perform public.expire_paid_credits(v_order.user_id);
  update public.payment_orders set status = 'paid', payment_key = p_mul_no, method = p_pay_type,
    approved_at = pg_catalog.now(), updated_at = pg_catalog.now() where order_id = p_order_id;
  perform public.activate_paid_plan(v_order.user_id, p_order_id);
  return 'paid';
end $$;

-- A cancelled request, or a payment cancelled/refunded (fully or partly) afterwards. A paid
-- order's active pass ends now and the credits it left are taken back.
create or replace function public.cancel_payapp_order(p_order_id text, p_mul_no text, p_reason text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_order public.payment_orders%rowtype; v_balance integer;
begin
  select * into v_order from public.payment_orders where order_id = p_order_id and provider = 'payapp' for update;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_order.user_id::text, 0));
  if v_order.status = 'canceled' then return 'already_canceled'; end if;
  if v_order.payment_key is not null and v_order.payment_key is distinct from p_mul_no then raise exception 'ORDER_ALREADY_PAID_OTHER'; end if;
  update public.payment_orders set status = 'canceled', fail_message = left(p_reason, 200),
    payment_key = coalesce(payment_key, p_mul_no), updated_at = pg_catalog.now() where order_id = p_order_id;
  if v_order.status <> 'paid' then return 'canceled'; end if;
  if exists (select 1 from public.user_plans where user_id = v_order.user_id and payment_order_id = p_order_id) then
    select balance into v_balance from public.wallets where user_id = v_order.user_id for update;
    if coalesce(v_balance, 0) > 0 then
      insert into public.credit_ledger(user_id, delta, reason, ref, bucket) values (v_order.user_id, -v_balance, 'revoke', 'revoke:' || p_order_id, 'paid')
        on conflict (reason, ref) do nothing;
      update public.wallets set balance = 0, updated_at = pg_catalog.now() where user_id = v_order.user_id;
    end if;
    update public.user_plans set plan_id = 'free', source = 'signup' where user_id = v_order.user_id;
  end if;
  return 'paid_canceled';
end $$;

-- What a refund of this order would be today (for the operator's refund screen).
create or replace function public.payapp_refund_quote(p_order_id text) returns jsonb
language sql stable security definer set search_path = '' as $$
  with o as (select * from public.payment_orders where order_id = p_order_id and provider = 'payapp' and status = 'paid'),
  r as (
    select o.*, case when public.active_paid_order(o.user_id) = o.order_id
      then least(coalesce((select balance from public.wallets where user_id = o.user_id), 0), o.credits) else 0 end as remaining
    from o
  )
  select pg_catalog.jsonb_build_object(
    'orderId', r.order_id, 'amount', r.amount, 'credits', r.credits, 'remaining', r.remaining, 'used', r.credits - r.remaining,
    'withinWithdrawal', r.approved_at > pg_catalog.now() - interval '7 days',
    'refund', case when r.remaining = r.credits and r.approved_at > pg_catalog.now() - interval '7 days' then r.amount
      else (r.amount::bigint * r.remaining / greatest(r.credits, 1))::integer end)
  from r;
$$;

revoke all on function public.active_paid_order(uuid) from public, anon, authenticated;
revoke all on function public.expire_paid_credits(uuid) from public, anon, authenticated, service_role;
revoke all on function public.payapp_refund_quote(text) from public, anon, authenticated;
grant execute on function public.active_paid_order(uuid) to service_role;
grant execute on function public.payapp_refund_quote(text) to service_role;
