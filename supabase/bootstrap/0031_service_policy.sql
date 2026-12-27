-- Credit costs, free-generation return time and request limits as data instead of numbers
-- inside functions. Starts with the values in force today, so applying it changes nothing.
-- Also adds the daily character registration limit, which starts when the new app calls it.
--
-- Change a policy on /admin/policy (change_service_policy: logged, takes effect at the next
-- request). Prices, monthly credits and the number of free generations stay in public.plans.
--
-- Requires 0025 and 0029: 0029 replaces the two enqueue functions, so running it later
-- would silently bring the fixed limits back. Apply before the app; the older app keeps working.
begin;

do $guard$
begin
  if to_regprocedure('public.payapp_catalog()') is null then raise exception 'Apply 0025 first'; end if;
  if exists (select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'wallets' and column_name = 'free_balance') then
    raise exception 'Apply 0029 first';
  end if;
end $guard$;

create table if not exists public.service_policy (
  id boolean primary key default true check (id),
  -- Paid credits one image costs.
  pose_credit_cost integer not null default 20 check (pose_credit_cost between 1 and 1000),
  concept_credit_cost integer not null default 10 check (concept_credit_cost between 1 and 1000),
  -- Hours until a used free generation comes back.
  free_return_hours integer not null default 24 check (free_return_hours between 1 and 720),
  -- Requests one member may make in any 60 minutes. Two separate counters.
  generation_hourly_limit integer not null default 3 check (generation_hourly_limit between 1 and 1000),
  photo_hourly_limit integer not null default 3 check (photo_hourly_limit between 1 and 1000),
  -- Free remakes of one finished image.
  quality_retry_limit integer not null default 2 check (quality_retry_limit between 0 and 100),
  -- Characters one member may register from their own images per 24-hour window, on any plan.
  character_daily_limit integer not null default 10 check (character_daily_limit between 1 and 1000)
);
insert into public.service_policy(id) values (true) on conflict (id) do nothing;
alter table public.service_policy enable row level security;
revoke all on public.service_policy from public, anon, authenticated, service_role;
grant select on public.service_policy to service_role;

-- Every rule reads the row here. `strict` raises when it is missing: a comparison with null
-- would let every request through.
create or replace function public.current_service_policy() returns public.service_policy
language plpgsql stable security definer set search_path = '' as $$
declare v_policy public.service_policy%rowtype;
begin
  select * into strict v_policy from public.service_policy;
  return v_policy;
end $$;
revoke all on function public.current_service_policy() from public, anon, authenticated, service_role;

create or replace function public.generation_credit_cost(p_kind text) returns integer
language sql stable security definer set search_path = '' as $$
  select case p_kind when 'concept' then p.concept_credit_cost else p.pose_credit_cost end
  from public.current_service_policy() p
$$;
create or replace function public.generation_credit_cost() returns integer
language sql stable security definer set search_path = '' as $$ select public.generation_credit_cost('pose') $$;

create or replace function public.free_credits_in_use(p_owner uuid, out in_use integer, out next_return timestamptz)
language sql stable security definer set search_path = '' as $$
  with p as (select pg_catalog.make_interval(hours => free_return_hours) as back_after from public.current_service_policy())
  select coalesce(sum(-l.delta), 0)::integer, min(l.created_at) + (select back_after from p)
  from public.credit_ledger l
  where l.user_id = p_owner and l.reason = 'generation' and l.bucket = 'free'
    and l.created_at > pg_catalog.now() - (select back_after from p)
    and not exists (select 1 from public.credit_ledger r where r.reason = 'refund' and r.ref = l.ref);
$$;

-- Change only the limit inside the two enqueue functions; stop if they are not as expected.
do $limits$
declare item record; definition text;
begin
  for item in select * from (values
    ('public.enqueue_metered_generation(uuid,text,jsonb,text,text,text,uuid,text,uuid[],jsonb,boolean)',
      'pg_catalog.now() - interval ''1 hour'') >= 3', 'pg_catalog.now() - interval ''1 hour'') >= ', 'generation_hourly_limit'),
    ('public.enqueue_quality_retry(uuid,uuid,text)',
      'event_kind = ''quality_retry'') >= 2', 'event_kind = ''quality_retry'') >= ', 'quality_retry_limit')
  ) as t(signature, fixed, prefix, policy) loop
    definition := pg_catalog.pg_get_functiondef(item.signature::regprocedure);
    if pg_catalog.strpos(definition, item.policy) > 0 then continue; end if;
    if (pg_catalog.length(definition) - pg_catalog.length(pg_catalog.replace(definition, item.fixed, ''))) <> pg_catalog.length(item.fixed) then
      raise exception 'Unexpected definition of %; migration not applied', item.signature;
    end if;
    execute pg_catalog.replace(definition, item.fixed, item.prefix || '(public.current_service_policy()).' || item.policy);
  end loop;
end $limits$;

create or replace function public.reserve_reference_pose_analysis(p_owner uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_owner is null then raise exception 'INVALID_OWNER'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('reference-pose:' || p_owner::text, 0));
  if not public.is_hourly_test_exempt(p_owner) and (select count(*) from public.reference_pose_policy_events where owner = p_owner and created_at > now() - interval '1 hour')
      >= (public.current_service_policy()).photo_hourly_limit then
    raise exception 'HOURLY_REFERENCE_LIMIT';
  end if;
  insert into public.reference_pose_policy_events(owner) values (p_owner);
end $$;

-- One 24-hour window per member. It opens at the first registration and starts over, whole, once
-- 24 hours have passed. Deleting a character does not give a registration back.
create table if not exists public.character_registration_windows (
  owner uuid primary key references auth.users(id) on delete cascade,
  started_at timestamptz not null,
  used integer not null check (used >= 0)
);
alter table public.character_registration_windows enable row level security;
revoke all on public.character_registration_windows from public, anon, authenticated, service_role;

-- Takes one registration and returns its window, which release needs. One statement on one row,
-- so parallel requests cannot pass the limit.
create or replace function public.reserve_character_registration(p_owner uuid) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare v_limit integer := (public.current_service_policy()).character_daily_limit; v_started timestamptz;
begin
  if p_owner is null then raise exception 'INVALID_OWNER'; end if;
  insert into public.character_registration_windows as w (owner, started_at, used) values (p_owner, pg_catalog.now(), 1)
    on conflict (owner) do update set
      started_at = case when w.started_at <= pg_catalog.now() - interval '24 hours' then pg_catalog.now() else w.started_at end,
      used = case when w.started_at <= pg_catalog.now() - interval '24 hours' then 1 else w.used + 1 end
    where w.started_at <= pg_catalog.now() - interval '24 hours' or w.used < v_limit or public.is_hourly_test_exempt(p_owner)
    returning w.started_at into v_started;
  if v_started is null then raise exception 'DAILY_CHARACTER_LIMIT'; end if;
  return v_started;
end $$;
-- For a registration that could not be saved.
create or replace function public.release_character_registration(p_owner uuid, p_started_at timestamptz) returns void
language sql security definer set search_path = '' as $$
  update public.character_registration_windows set used = used - 1 where owner = p_owner and started_at = p_started_at and used > 0;
$$;
revoke all on function public.reserve_character_registration(uuid) from public, anon, authenticated;
revoke all on function public.release_character_registration(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.reserve_character_registration(uuid) to service_role;
grant execute on function public.release_character_registration(uuid, timestamptz) to service_role;

-- Same as 0003 plus `limit` and `character`.
create or replace function public.hourly_usage_status(p_owner uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'exempt', public.is_hourly_test_exempt(p_owner),
    'generation', (select pg_catalog.jsonb_build_object('used', count(*), 'nextAt', min(created_at) + interval '1 hour', 'limit', p.generation_hourly_limit)
      from public.generation_policy_events where owner = p_owner and event_kind = 'initial' and created_at > now() - interval '1 hour'),
    'reference', (select pg_catalog.jsonb_build_object('used', count(*), 'nextAt', min(created_at) + interval '1 hour', 'limit', p.photo_hourly_limit)
      from public.reference_pose_policy_events where owner = p_owner and created_at > now() - interval '1 hour'),
    'character', (select pg_catalog.jsonb_build_object('used', coalesce(max(used), 0), 'nextAt', min(started_at) + interval '24 hours', 'limit', p.character_daily_limit)
      from public.character_registration_windows where owner = p_owner and used > 0 and started_at > now() - interval '24 hours')
  ) from public.current_service_policy() p;
$$;

-- Same as 0025 plus `freeReturnHours`.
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
    'freeReturnHours', (public.current_service_policy()).free_return_hours,
    'paid', case when public.active_paid_order(p_owner) is not null then w.balance else 0 end)
  from pl, u, w;
$$;

-- What visitors may see. No member data.
create or replace function public.public_service_policy() returns jsonb
language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'freeGenerations', (select daily_free_credits from public.plans where id = 'free'),
    'freeReturnHours', p.free_return_hours)
  from public.current_service_policy() p;
$$;
revoke all on function public.public_service_policy() from public, anon, authenticated;
grant execute on function public.public_service_policy() to service_role;

-- Changes made on /admin/policy. changed_by has no foreign key: the record outlives the account.
create table if not exists public.service_policy_changes (
  id bigint generated always as identity primary key,
  key text not null,
  old_value integer not null,
  new_value integer not null,
  changed_by uuid not null,
  changed_at timestamptz not null default now()
);
alter table public.service_policy_changes enable row level security;
revoke all on public.service_policy_changes from public, anon, authenticated, service_role;

create or replace function public.admin_service_policy() returns jsonb
language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'values', (select pg_catalog.to_jsonb(p) - 'id' from public.current_service_policy() p)
      || (select pg_catalog.jsonb_build_object('free.daily_free_credits', daily_free_credits) from public.plans where id = 'free')
      || (select pg_catalog.jsonb_object_agg(id || '.price_krw', price_krw) || pg_catalog.jsonb_object_agg(id || '.monthly_credits', monthly_credits)
          from public.plans where id in ('basic','pro','studio')),
    'changes', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('key', c.key, 'from', c.old_value, 'to', c.new_value, 'by', c.changed_by, 'at', c.changed_at) order by c.id desc)
      from (select * from public.service_policy_changes order by id desc limit 30) c), '[]'::jsonb));
$$;

-- One value at a time. p_from must be the value now in force, so two administrators cannot
-- overwrite each other. The route checks who the administrator is.
create or replace function public.change_service_policy(p_admin uuid, p_key text, p_from integer, p_to integer) returns void
language plpgsql security definer set search_path = '' as $$
declare v_plan text := pg_catalog.split_part(p_key, '.', 1); v_column text := pg_catalog.split_part(p_key, '.', 2); v_count integer;
begin
  if p_admin is null or p_from is null or p_to is null then raise exception 'INVALID_POLICY'; end if;
  if p_key in ('pose_credit_cost','concept_credit_cost','free_return_hours','generation_hourly_limit',
      'photo_hourly_limit','quality_retry_limit','character_daily_limit') then
    execute pg_catalog.format('update public.service_policy set %1$I = $1 where %1$I = $2', p_key) using p_to, p_from;
  elsif p_key = 'free.daily_free_credits' or p_key ~ '^(basic|pro|studio)[.](price_krw|monthly_credits)$' then
    if not (case v_column when 'daily_free_credits' then p_to between 0 and 1000
        when 'price_krw' then p_to between 1000 and 10000000 else p_to between 1 and 1000000 end) then
      raise exception 'POLICY_OUT_OF_RANGE' using errcode = 'check_violation';
    end if;
    execute pg_catalog.format('update public.plans set %1$I = $1 where id = $3 and %1$I = $2', v_column) using p_to, p_from, v_plan;
  else
    raise exception 'INVALID_POLICY';
  end if;
  get diagnostics v_count = row_count;
  if v_count <> 1 then raise exception 'POLICY_CHANGED'; end if;
  insert into public.service_policy_changes(key, old_value, new_value, changed_by) values (p_key, p_from, p_to, p_admin);
end $$;
revoke all on function public.admin_service_policy() from public, anon, authenticated;
revoke all on function public.change_service_policy(uuid, text, integer, integer) from public, anon, authenticated;
grant execute on function public.admin_service_policy() to service_role;
grant execute on function public.change_service_policy(uuid, text, integer, integer) to service_role;

commit;
