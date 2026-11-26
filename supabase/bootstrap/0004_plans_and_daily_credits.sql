-- Rebuild project only; do not apply to the legacy service. Run in one transaction.
-- Ends the "every member is unlimited" beta:
--   * Every member starts on the free plan: 10 credits, refilled to 10 when 24 hours
--     have passed since the last refill (checked lazily at the next generation).
--   * A new pose or concept generation costs generation_credit_cost() credits.
--     Free credits are spent before paid credits. Failed jobs are refunded to the
--     bucket they came from. Quality retries stay free of charge.
--   * Paid plans exist in the catalog but can only be activated by
--     activate_paid_plan(), which requires a paid payment_orders row for that plan.
--     Nothing in the app calls it until subscription billing is connected.
--   * The admin plan is unlimited and exempt from the hourly limit. Only the database
--     owner can grant it (grant_admin_plan); the app's service role cannot.
-- Compatibility: p_unlimited on enqueue_metered_generation now only means
-- "demo mode, do not charge". Older deployments that still pass true for everyone
-- keep working without charging until the new app version is deployed.
begin;

create table public.plans (
  id text primary key,
  name text not null,
  kind text not null check (kind in ('free','paid','admin')),
  price_krw integer not null default 0 check (price_krw >= 0),
  monthly_credits integer not null default 0 check (monthly_credits >= 0),
  daily_free_credits integer not null default 0 check (daily_free_credits >= 0),
  sort integer not null default 0
);
-- Paid values mirror lib/payments/monthly-plans.ts (S19). They are sample values in the
-- November request; change both together.
insert into public.plans(id, name, kind, price_krw, monthly_credits, daily_free_credits, sort) values
  ('free', '무료', 'free', 0, 0, 10, 0),
  ('basic', 'Basic', 'paid', 39000, 1000, 0, 1),
  ('pro', 'Pro', 'paid', 79000, 2400, 0, 2),
  ('studio', 'Studio', 'paid', 149000, 5000, 0, 3),
  ('admin', '관리자', 'admin', 0, 0, 0, 99);

create table public.user_plans (
  user_id uuid primary key references auth.users(id) on delete cascade,
  plan_id text not null references public.plans(id),
  source text not null check (source in ('signup','payment','developer')),
  payment_order_id text references public.payment_orders(order_id),
  current_period_end timestamptz,
  updated_at timestamptz not null default now()
);
create index user_plans_plan_idx on public.user_plans(plan_id);

-- Each plan kind can only come from its own path.
create function public.validate_user_plan() returns trigger
language plpgsql set search_path = '' as $$
declare v_kind text;
begin
  select kind into v_kind from public.plans where id = new.plan_id;
  if v_kind = 'admin' and new.source <> 'developer' then raise exception 'ADMIN_PLAN_DEVELOPER_ONLY'; end if;
  if v_kind = 'paid' and (new.source <> 'payment' or new.current_period_end is null or not exists (
      select 1 from public.payment_orders o where o.order_id = new.payment_order_id and o.user_id = new.user_id
        and o.status = 'paid' and o.pack_id = new.plan_id))
    then raise exception 'PLAN_PAYMENT_REQUIRED'; end if;
  if v_kind <> 'paid' then new.payment_order_id := null; new.current_period_end := null; end if;
  new.updated_at := pg_catalog.now();
  return new;
end $$;
create trigger user_plans_validate before insert or update on public.user_plans
  for each row execute function public.validate_user_plan();

alter table public.plans enable row level security;
alter table public.user_plans enable row level security;
create policy plans_select_all on public.plans for select to anon, authenticated using (true);
create policy user_plans_select_own on public.user_plans for select to authenticated using ((select auth.uid()) = user_id);
revoke all on public.plans, public.user_plans from public, anon, authenticated, service_role;
grant select on public.plans to anon, authenticated, service_role;
-- No write privilege for the app: plans change only through the functions below.
grant select on public.user_plans to authenticated, service_role;

alter table public.wallets
  add column free_balance integer not null default 0 check (free_balance >= 0),
  add column free_refilled_at timestamptz;
alter table public.credit_ledger
  add column bucket text not null default 'paid' check (bucket in ('free','paid'));
alter table public.credit_ledger drop constraint credit_ledger_reason_check;
alter table public.credit_ledger add constraint credit_ledger_reason_check
  check (reason in ('topup','generation','refund','adjust','free_refill'));

insert into public.wallets(user_id) select id from auth.users on conflict (user_id) do nothing;
insert into public.user_plans(user_id, plan_id, source) select id, 'free', 'signup' from auth.users
  on conflict (user_id) do nothing;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.wallets(user_id) values (new.id) on conflict (user_id) do nothing;
  insert into public.user_plans(user_id, plan_id, source) values (new.id, 'free', 'signup') on conflict (user_id) do nothing;
  return new;
end $$;

create function public.generation_credit_cost() returns integer
language sql immutable set search_path = '' as $$ select 1 $$;

-- A paid plan past its period falls back to free. Users without a row are free.
create function public.effective_plan_id(p_owner uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select case when p.kind = 'paid' and (up.current_period_end is null or up.current_period_end <= pg_catalog.now())
      then 'free' else up.plan_id end
    from public.user_plans up join public.plans p on p.id = up.plan_id where up.user_id = p_owner), 'free');
$$;

-- Previously immutable; now also exempts admin-plan members.
create or replace function public.is_hourly_test_exempt(p_owner uuid)
returns boolean language sql stable set search_path = '' as $$
  select p_owner = any(array[
    'd4d56f30-0e0a-4d19-ab86-ba2de42d3cc4'::uuid,
    '4bdf9c63-2b6c-44d4-841d-010fb361014a'::uuid,
    'f1473558-f78e-4aac-b99c-b873db075117'::uuid,
    '8f3bb37a-1833-480a-914a-a80981250dfc'::uuid,
    '067dff45-509a-4878-857f-f547951014ab'::uuid
  ]) or exists (select 1 from public.user_plans where user_id = p_owner and plan_id = 'admin');
$$;

-- Internal: called inside enqueue under the owner's advisory lock.
create function public.charge_generation_credit(p_owner uuid, p_generation uuid, p_plan text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_cost integer := public.generation_credit_cost(); v_daily integer; v_wallet public.wallets%rowtype; v_bucket text;
begin
  insert into public.wallets(user_id) values (p_owner) on conflict (user_id) do nothing;
  select * into v_wallet from public.wallets where user_id = p_owner for update;
  select daily_free_credits into v_daily from public.plans where id = p_plan;
  if coalesce(v_daily, 0) > 0 and (v_wallet.free_refilled_at is null or v_wallet.free_refilled_at + interval '24 hours' <= pg_catalog.now()) then
    if v_wallet.free_balance < v_daily then
      insert into public.credit_ledger(user_id, delta, reason, ref, bucket)
        values (p_owner, v_daily - v_wallet.free_balance, 'free_refill', 'free:' || p_generation::text, 'free');
    end if;
    update public.wallets set free_balance = greatest(free_balance, v_daily), free_refilled_at = pg_catalog.now(), updated_at = pg_catalog.now()
      where user_id = p_owner returning * into v_wallet;
  end if;
  if v_wallet.free_balance >= v_cost then
    update public.wallets set free_balance = free_balance - v_cost, updated_at = pg_catalog.now() where user_id = p_owner;
    v_bucket := 'free';
  elsif v_wallet.balance >= v_cost then
    update public.wallets set balance = balance - v_cost, updated_at = pg_catalog.now() where user_id = p_owner;
    v_bucket := 'paid';
  else
    raise exception 'INSUFFICIENT_CREDITS';
  end if;
  insert into public.credit_ledger(user_id, delta, reason, ref, bucket) values (p_owner, -v_cost, 'generation', p_generation::text, v_bucket);
end $$;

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
    -- Free credits never exceed the daily allowance, even across a refill.
    update public.wallets set free_balance = least(free_balance + v_amount,
        greatest(free_balance, (select daily_free_credits from public.plans where id = 'free'))), updated_at = pg_catalog.now()
      where user_id = v_user;
  else
    update public.wallets set balance = balance + v_amount, updated_at = pg_catalog.now() where user_id = v_user;
  end if;
end $$;

-- Same as the deployed definition except: p_unlimited only skips charging (demo),
-- admin plans skip charging, and every other new job is charged.
create or replace function public.enqueue_metered_generation(
  p_character_id uuid, p_provider text, p_pose jsonb, p_render_path text,
  p_extra_prompt text, p_idempotency_key text, p_owner uuid, p_kind text,
  p_character_ids uuid[] default null, p_figure_layout jsonb default null,
  p_unlimited boolean default false
) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_ids uuid[]; v_snapshot jsonb; v_plan text;
begin
  if p_owner is null or p_kind not in ('pose','concept') then raise exception 'INVALID_GENERATION_REQUEST'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_owner::text, 0));
  v_ids := coalesce(p_character_ids, array[p_character_id]);
  select pg_catalog.array_agg(id order by first_ord) into v_ids from
    (select id, min(ord) as first_ord from pg_catalog.unnest(v_ids) with ordinality as u(id,ord) group by id) as d;
  if p_idempotency_key is not null then
    select generation_id into v_id from public.generation_policy_events where owner = p_owner and idempotency_key = p_idempotency_key and event_kind = 'initial';
    if v_id is not null then
      if not exists (select 1 from public.generations where id = v_id and owner = p_owner) then raise exception 'IDEMPOTENCY_TARGET_DELETED'; end if;
      if exists (select 1 from public.generations g where g.id = v_id and
          (g.character_id is distinct from p_character_id or g.provider is distinct from p_provider or
           g.pose is distinct from p_pose or g.extra_prompt is distinct from p_extra_prompt or
           g.kind is distinct from p_kind or g.figure_layout is distinct from p_figure_layout))
         or (select pg_catalog.array_agg(character_id order by sort, character_id) from public.generation_characters where generation_id = v_id) is distinct from v_ids
      then raise exception 'IDEMPOTENCY_KEY_CONFLICT'; end if;
      return v_id;
    end if;
    if exists (select 1 from public.generation_policy_events where owner = p_owner and idempotency_key = p_idempotency_key) then raise exception 'IDEMPOTENCY_KEY_CONFLICT'; end if;
  end if;
  if exists (select 1 from public.generations where owner = p_owner and status in ('queued','processing')) then raise exception 'GENERATION_IN_PROGRESS'; end if;
  if not public.is_hourly_test_exempt(p_owner) and (select count(*) from public.generation_policy_events where owner = p_owner and event_kind = 'initial' and created_at > pg_catalog.now() - interval '1 hour') >= 3
    then raise exception 'HOURLY_GENERATION_LIMIT'; end if;
  perform 1 from public.characters where owner = p_owner and id = any(v_ids) order by id for share;
  if p_character_id is null or not coalesce(p_character_id = any(v_ids), false) or exists (
    select 1 from pg_catalog.unnest(v_ids) as ids(id) where ids.id is null or not exists
      (select 1 from public.characters c where c.id = ids.id and c.owner = p_owner and c.deleted_at is null)
  ) then raise exception 'INVALID_CHARACTER_OWNER'; end if;
  v_snapshot := public.generation_character_snapshot(p_owner, v_ids);
  insert into public.generations (character_id, owner, provider, pose, render_path, extra_prompt,
    idempotency_key, status, kind, figure_layout, input_snapshot_required)
  values (p_character_id, p_owner, p_provider, p_pose, p_render_path, p_extra_prompt,
    p_idempotency_key, 'queued', p_kind, p_figure_layout, true) returning id into v_id;
  v_plan := public.effective_plan_id(p_owner);
  if p_unlimited is distinct from true and v_plan <> 'admin' then
    perform public.charge_generation_credit(p_owner, v_id, v_plan);
  end if;
  insert into public.generation_characters (generation_id, character_id, owner, sort)
    select v_id, ids.id, p_owner, (ids.ord-1)::integer from pg_catalog.unnest(v_ids) with ordinality as ids(id,ord);
  insert into public.job_outbox (generation_id, payload) values (v_id, pg_catalog.jsonb_build_object('generationId', v_id));
  insert into public.generation_policy_events(generation_id, owner, root_id, event_kind, idempotency_key, character_snapshot)
    values (v_id, p_owner, v_id, 'initial', p_idempotency_key, v_snapshot);
  return v_id;
end $$;

-- Read-only view of the account's plan and credits. A refill that is due is shown as
-- available; it is written at the next generation.
create function public.credit_status(p_owner uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  with pl as (select p.* from public.plans p where p.id = public.effective_plan_id(p_owner)),
  w as (select coalesce(max(free_balance), 0) as free_balance, max(free_refilled_at) as free_refilled_at, coalesce(max(balance), 0) as balance
        from public.wallets where user_id = p_owner),
  s as (select pl.*, w.*, pl.daily_free_credits > 0 and (w.free_refilled_at is null or w.free_refilled_at + interval '24 hours' <= pg_catalog.now()) as due from pl, w)
  select pg_catalog.jsonb_build_object(
    'plan', pg_catalog.jsonb_build_object('id', s.id, 'name', s.name, 'kind', s.kind,
      'dailyFreeCredits', s.daily_free_credits, 'monthlyCredits', s.monthly_credits,
      'periodEnd', (select current_period_end from public.user_plans where user_id = p_owner and plan_id = s.id)),
    'unlimited', s.kind = 'admin',
    'cost', public.generation_credit_cost(),
    'free', case when s.due then greatest(s.free_balance, s.daily_free_credits) else s.free_balance end,
    'freeRefillAt', case when s.daily_free_credits > 0 and not s.due then s.free_refilled_at + interval '24 hours' end,
    'paid', s.balance)
  from s;
$$;

-- Not called by the app yet: subscription billing must create a paid order first.
create function public.activate_paid_plan(p_user uuid, p_order_id text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_order public.payment_orders%rowtype; v_plan public.plans%rowtype;
begin
  if p_user is null or p_order_id is null then raise exception 'PLAN_PAYMENT_REQUIRED'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user::text, 0));
  select * into v_order from public.payment_orders where order_id = p_order_id and user_id = p_user and status = 'paid' for update;
  if not found then raise exception 'PLAN_PAYMENT_REQUIRED'; end if;
  select * into v_plan from public.plans where id = v_order.pack_id and kind = 'paid';
  if not found or v_order.amount <> v_plan.price_krw then raise exception 'PLAN_PAYMENT_MISMATCH'; end if;
  if exists (select 1 from public.credit_ledger where reason = 'topup' and ref = 'plan:' || p_order_id) then return; end if;
  if exists (select 1 from public.user_plans where user_id = p_user and plan_id = 'admin') then raise exception 'ADMIN_PLAN_ACTIVE'; end if;
  insert into public.user_plans(user_id, plan_id, source, payment_order_id, current_period_end)
    values (p_user, v_plan.id, 'payment', p_order_id, pg_catalog.now() + interval '1 month')
    on conflict (user_id) do update set plan_id = excluded.plan_id, source = excluded.source,
      payment_order_id = excluded.payment_order_id, current_period_end = excluded.current_period_end;
  insert into public.wallets(user_id) values (p_user) on conflict (user_id) do nothing;
  insert into public.credit_ledger(user_id, delta, reason, ref, bucket) values (p_user, v_plan.monthly_credits, 'topup', 'plan:' || p_order_id, 'paid');
  update public.wallets set balance = balance + v_plan.monthly_credits, updated_at = pg_catalog.now() where user_id = p_user;
end $$;

-- Developer-only: run as the database owner (SQL editor / psql). Not granted to the app.
create function public.grant_admin_plan(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from auth.users where id = p_user) then raise exception 'USER_NOT_FOUND'; end if;
  insert into public.user_plans(user_id, plan_id, source) values (p_user, 'admin', 'developer')
    on conflict (user_id) do update set plan_id = 'admin', source = 'developer';
end $$;
create function public.revoke_admin_plan(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.user_plans set plan_id = 'free', source = 'signup' where user_id = p_user and plan_id = 'admin';
end $$;

revoke all on function public.validate_user_plan() from public, anon, authenticated, service_role;
revoke all on function public.generation_credit_cost() from public, anon, authenticated;
revoke all on function public.effective_plan_id(uuid) from public, anon, authenticated;
revoke all on function public.charge_generation_credit(uuid,uuid,text) from public, anon, authenticated, service_role;
revoke all on function public.credit_status(uuid) from public, anon, authenticated;
revoke all on function public.activate_paid_plan(uuid,text) from public, anon, authenticated;
revoke all on function public.grant_admin_plan(uuid) from public, anon, authenticated, service_role;
revoke all on function public.revoke_admin_plan(uuid) from public, anon, authenticated, service_role;
revoke all on function public.is_hourly_test_exempt(uuid) from public, anon, authenticated;
revoke all on function public.credit_refund(uuid) from public, anon, authenticated;
revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.enqueue_metered_generation(uuid,text,jsonb,text,text,text,uuid,text,uuid[],jsonb,boolean) from public, anon, authenticated;
grant execute on function public.generation_credit_cost() to service_role;
grant execute on function public.effective_plan_id(uuid) to service_role;
grant execute on function public.credit_status(uuid) to service_role;
grant execute on function public.activate_paid_plan(uuid,text) to service_role;
grant execute on function public.is_hourly_test_exempt(uuid) to service_role;
grant execute on function public.credit_refund(uuid) to service_role;
grant execute on function public.enqueue_metered_generation(uuid,text,jsonb,text,text,text,uuid,text,uuid[],jsonb,boolean) to service_role;
commit;
