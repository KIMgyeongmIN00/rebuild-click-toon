-- Free credits as a stack (2026-11-27): each free credit spent comes back on its own
-- 24 hours after it was spent, up to the plan's daily_free_credits (10). Replaces the
-- 0004 rule that topped the balance up to 10 once 24 hours had passed since the last refill.
--
-- The count is derived from the ledger: free credits in use = free generation charges in
-- the last 24 hours that were not refunded. wallets.free_balance is kept as a cache of what
-- is available; free_refilled_at is no longer used. Same RPC names and credit_status shape,
-- so the deployed app keeps working (freeRefillAt now means "the next credit returns at").

create index if not exists credit_ledger_free_use_idx on public.credit_ledger(user_id, created_at)
  where reason = 'generation' and bucket = 'free';

-- Free credits spent in the last 24 hours and not refunded, and when the oldest of them returns.
create or replace function public.free_credits_in_use(p_owner uuid, out in_use integer, out next_return timestamptz)
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(-l.delta), 0)::integer, min(l.created_at) + interval '24 hours'
  from public.credit_ledger l
  where l.user_id = p_owner and l.reason = 'generation' and l.bucket = 'free'
    and l.created_at > pg_catalog.now() - interval '24 hours'
    and not exists (select 1 from public.credit_ledger r where r.reason = 'refund' and r.ref = l.ref);
$$;

create or replace function public.free_credits_available(p_owner uuid, p_plan text) returns integer
language sql stable security definer set search_path = '' as $$
  select greatest(coalesce((select daily_free_credits from public.plans where id = p_plan), 0)
    - (select in_use from public.free_credits_in_use(p_owner)), 0);
$$;

-- Internal: called inside enqueue under the owner's advisory lock.
create or replace function public.charge_generation_credit(p_owner uuid, p_generation uuid, p_plan text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_cost integer := public.generation_credit_cost(); v_free integer; v_wallet public.wallets%rowtype; v_bucket text;
begin
  insert into public.wallets(user_id) values (p_owner) on conflict (user_id) do nothing;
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

-- A failed job gives its credit back once. A free credit simply stops counting as in use,
-- so the balance can never pass the daily allowance.
create or replace function public.credit_refund(p_generation uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_user uuid; v_amount integer; v_bucket text;
begin
  select user_id, -delta, bucket into v_user, v_amount, v_bucket from public.credit_ledger
    where reason = 'generation' and ref = p_generation::text limit 1;
  if v_user is null then return; end if;
  insert into public.credit_ledger(user_id, delta, reason, ref, bucket)
    values (v_user, v_amount, 'refund', p_generation::text, v_bucket) on conflict (reason, ref) do nothing;
  if not found then return; end if;
  if v_bucket = 'free' then
    update public.wallets set free_balance = public.free_credits_available(v_user, public.effective_plan_id(v_user)), updated_at = pg_catalog.now()
      where user_id = v_user;
  else
    update public.wallets set balance = balance + v_amount, updated_at = pg_catalog.now() where user_id = v_user;
  end if;
end $$;

-- Read-only view of the account's plan and credits. freeRefillAt: when the next spent free credit returns.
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
    'paid', w.balance)
  from pl, u, w;
$$;

revoke all on function public.free_credits_in_use(uuid) from public, anon, authenticated;
revoke all on function public.free_credits_available(uuid, text) from public, anon, authenticated;
revoke all on function public.charge_generation_credit(uuid, uuid, text) from public, anon, authenticated, service_role;
revoke all on function public.credit_refund(uuid) from public, anon, authenticated;
revoke all on function public.credit_status(uuid) from public, anon, authenticated;
grant execute on function public.credit_refund(uuid) to service_role;
grant execute on function public.credit_status(uuid) to service_role;

-- Bring every wallet's cached free balance in line with the new rule.
update public.wallets w set free_balance = public.free_credits_available(w.user_id, public.effective_plan_id(w.user_id)), updated_at = pg_catalog.now();
