-- The quote version is a comparison value, never an authorization token.
begin;
create or replace function public.payapp_offer(p public.plans) returns jsonb
language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'id', p.id, 'name', p.name, 'price', p.price_krw, 'credits', p.monthly_credits,
    'version', pg_catalog.concat_ws(':', p.id, p.price_krw, p.monthly_credits,
      public.generation_credit_cost('pose'), public.generation_credit_cost('concept'), p.name))
  where p.id in ('basic','pro','studio') and p.kind = 'paid' and p.price_krw > 0 and p.monthly_credits > 0;
$$;
revoke all on function public.payapp_offer(public.plans) from public, anon, authenticated, service_role;

create or replace function public.payapp_catalog() returns jsonb
language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'cost', public.generation_credit_cost('pose'), 'conceptCost', public.generation_credit_cost('concept'),
    'plans', coalesce(pg_catalog.jsonb_agg(offer order by sort) filter (where offer is not null), '[]'::jsonb))
  from (select public.payapp_offer(p) offer, p.sort from public.plans p) as available;
$$;
revoke all on function public.payapp_catalog() from public, anon, authenticated;
grant execute on function public.payapp_catalog() to service_role;

create or replace function public.create_payapp_order(p_owner uuid, p_order_id text, p_plan text, p_version text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_plan public.plans%rowtype; v_offer jsonb;
begin
  if p_owner is null or p_order_id is null or p_order_id !~ '^pa_[a-f0-9]{32}$' then raise exception 'INVALID_ORDER'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_owner::text, 0));
  if exists (select 1 from public.user_plans where user_id = p_owner and plan_id = 'admin') then raise exception 'ADMIN_PLAN_ACTIVE'; end if;
  if public.active_paid_order(p_owner) is not null then raise exception 'PLAN_ACTIVE'; end if;
  select * into v_plan from public.plans where id = p_plan for share;
  v_offer := public.payapp_offer(v_plan);
  if v_offer is null or (v_offer->>'version') is distinct from p_version then raise exception 'PLAN_CHANGED'; end if;
  insert into public.payment_orders(order_id, user_id, pack_id, amount, credits, status, provider)
    values(p_order_id, p_owner, v_plan.id, v_plan.price_krw, v_plan.monthly_credits, 'pending', 'payapp');
  return v_offer;
end $$;
revoke all on function public.create_payapp_order(uuid,text,text,text) from public, anon, authenticated;
grant execute on function public.create_payapp_order(uuid,text,text,text) to service_role;

-- Payment callbacks already verify the stored amount. Preserve the agreed credits
-- even if the catalog has changed between checkout and the verified callback.
create or replace function public.activate_paid_plan(p_user uuid, p_order_id text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_order public.payment_orders%rowtype; v_plan public.plans%rowtype;
begin
  if p_user is null or p_order_id is null then raise exception 'PLAN_PAYMENT_REQUIRED'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user::text, 0));
  select * into v_order from public.payment_orders where order_id = p_order_id and user_id = p_user and status = 'paid' for update;
  if not found then raise exception 'PLAN_PAYMENT_REQUIRED'; end if;
  select * into v_plan from public.plans where id = v_order.pack_id and kind = 'paid';
  if not found or v_order.credits <= 0 or
    (v_order.provider <> 'payapp' and (v_order.amount <> v_plan.price_krw or v_order.credits <> v_plan.monthly_credits)) then raise exception 'PLAN_PAYMENT_MISMATCH'; end if;
  if exists (select 1 from public.credit_ledger where reason = 'topup' and ref = 'plan:' || p_order_id) then return; end if;
  if exists (select 1 from public.user_plans where user_id = p_user and plan_id = 'admin') then raise exception 'ADMIN_PLAN_ACTIVE'; end if;
  if public.active_paid_order(p_user) is not null then raise exception 'PLAN_ACTIVE'; end if;
  insert into public.user_plans(user_id, plan_id, source, payment_order_id, current_period_end)
    values (p_user, v_plan.id, 'payment', p_order_id, pg_catalog.now() + interval '1 month')
    on conflict (user_id) do update set plan_id = excluded.plan_id, source = excluded.source,
      payment_order_id = excluded.payment_order_id, current_period_end = excluded.current_period_end;
  insert into public.wallets(user_id) values (p_user) on conflict (user_id) do nothing;
  insert into public.credit_ledger(user_id, delta, reason, ref, bucket) values (p_user, v_order.credits, 'topup', 'plan:' || p_order_id, 'paid');
  update public.wallets set balance = balance + v_order.credits, updated_at = pg_catalog.now() where user_id = p_user;
end $$;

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
  if v_order.status <> 'pending' then raise exception 'ORDER_NOT_PENDING'; end if;
  v_active := public.active_paid_order(v_order.user_id);
  if (v_active is not null and v_active <> p_order_id)
    or exists (select 1 from public.user_plans where user_id = v_order.user_id and plan_id = 'admin') then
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

create or replace function public.credit_status(p_owner uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  with pl as (select p.* from public.plans p where p.id = public.effective_plan_id(p_owner)),
  u as (select * from public.free_credits_in_use(p_owner)),
  w as (select coalesce(max(balance), 0) as balance from public.wallets where user_id = p_owner)
  select pg_catalog.jsonb_build_object(
    'plan', pg_catalog.jsonb_build_object('id', pl.id, 'name', pl.name, 'kind', pl.kind,
      'dailyFreeCredits', pl.daily_free_credits, 'monthlyCredits', coalesce(
        (select o.credits from public.payment_orders o where o.user_id = p_owner
          and o.order_id = public.active_paid_order(p_owner) and o.status = 'paid'), pl.monthly_credits),
      'periodEnd', (select current_period_end from public.user_plans where user_id = p_owner and plan_id = pl.id)),
    'unlimited', pl.kind = 'admin',
    'cost', public.generation_credit_cost('pose'),
    'conceptCost', public.generation_credit_cost('concept'),
    'free', greatest(pl.daily_free_credits - u.in_use, 0),
    'freeRefillAt', case when pl.daily_free_credits > 0 and u.in_use > 0 then u.next_return end,
    'paid', case when public.active_paid_order(p_owner) is not null then w.balance else 0 end)
  from pl, u, w;
$$;

commit;
