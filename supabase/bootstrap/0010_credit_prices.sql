-- Credit prices (2026-11-28).
--   * Free plan: counted in generations, not credits. Up to 10 free generations; each one
--     used comes back 24 hours after it was used (0005). Any kind of generation uses one.
--   * Credits are the paid unit only: a pose image costs 20 credits, an AI concept art 10.
-- Free ledger rows keep delta -1 (one generation), so free_credits_in_use still counts
-- generations. Refunds return whatever the ledger row took, so they need no change.

create or replace function public.generation_credit_cost(p_kind text) returns integer
language sql immutable set search_path = '' as $$
  select case p_kind when 'concept' then 10 else 20 end
$$;
-- Kept for older callers: the price of a pose image.
create or replace function public.generation_credit_cost() returns integer
language sql immutable set search_path = '' as $$ select 20 $$;

create or replace function public.charge_generation_credit(p_owner uuid, p_generation uuid, p_plan text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_kind text; v_cost integer; v_free integer; v_wallet public.wallets%rowtype; v_bucket text; v_delta integer;
begin
  select kind into v_kind from public.generations where id = p_generation;
  v_cost := public.generation_credit_cost(coalesce(v_kind, 'pose'));
  insert into public.wallets(user_id) values (p_owner) on conflict (user_id) do nothing;
  perform public.expire_paid_credits(p_owner);
  select * into v_wallet from public.wallets where user_id = p_owner for update;
  v_free := public.free_credits_available(p_owner, p_plan);
  if v_free >= 1 then
    v_bucket := 'free'; v_delta := 1; v_free := v_free - 1;
  elsif v_wallet.balance >= v_cost then
    update public.wallets set balance = balance - v_cost, updated_at = pg_catalog.now() where user_id = p_owner;
    v_bucket := 'paid'; v_delta := v_cost;
  else
    raise exception 'INSUFFICIENT_CREDITS';
  end if;
  insert into public.credit_ledger(user_id, delta, reason, ref, bucket) values (p_owner, -v_delta, 'generation', p_generation::text, v_bucket);
  update public.wallets set free_balance = v_free, updated_at = pg_catalog.now() where user_id = p_owner;
end $$;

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
    'cost', public.generation_credit_cost('pose'),
    'conceptCost', public.generation_credit_cost('concept'),
    'free', greatest(pl.daily_free_credits - u.in_use, 0),
    'freeRefillAt', case when pl.daily_free_credits > 0 and u.in_use > 0 then u.next_return end,
    'paid', case when public.active_paid_order(p_owner) is not null then w.balance else 0 end)
  from pl, u, w;
$$;

revoke all on function public.generation_credit_cost(text) from public, anon, authenticated;
grant execute on function public.generation_credit_cost(text) to service_role;
