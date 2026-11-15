-- Rebuild project only. Preserve the existing enqueue implementation and alter
-- only its hourly decision; fail closed if the deployed function differs.
begin;
create or replace function public.is_hourly_test_exempt(p_owner uuid)
returns boolean language sql immutable set search_path = '' as $$
  select p_owner = any(array[
    'd4d56f30-0e0a-4d19-ab86-ba2de42d3cc4'::uuid,
    '4bdf9c63-2b6c-44d4-841d-010fb361014a'::uuid,
    'f1473558-f78e-4aac-b99c-b873db075117'::uuid,
    '8f3bb37a-1833-480a-914a-a80981250dfc'::uuid,
    '067dff45-509a-4878-857f-f547951014ab'::uuid
  ]);
$$;
revoke all on function public.is_hourly_test_exempt(uuid) from public, anon, authenticated;
grant execute on function public.is_hourly_test_exempt(uuid) to service_role;

do $migration$
declare definition text; old_clause text := 'if (select count(*) from public.generation_policy_events where owner = p_owner and event_kind = ''initial'' and created_at > pg_catalog.now() - interval ''1 hour'') >= 3';
begin
  select pg_catalog.pg_get_functiondef('public.enqueue_metered_generation(uuid,text,jsonb,text,text,text,uuid,text,uuid[],jsonb,boolean)'::regprocedure) into definition;
  if pg_catalog.strpos(definition, 'if not public.is_hourly_test_exempt(p_owner) and (select count(*)') > 0 then return; end if;
  if pg_catalog.strpos(definition, old_clause) = 0 or pg_catalog.strpos(pg_catalog.replace(definition, old_clause, ''), old_clause) > 0 then
    raise exception 'Unexpected enqueue function definition; migration not applied';
  end if;
  execute pg_catalog.replace(definition, old_clause, 'if not public.is_hourly_test_exempt(p_owner) and (select count(*) from public.generation_policy_events where owner = p_owner and event_kind = ''initial'' and created_at > pg_catalog.now() - interval ''1 hour'') >= 3');
end $migration$;

create table if not exists public.reference_pose_policy_events (
  id bigint generated always as identity primary key,
  owner uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists reference_pose_policy_events_rate_idx on public.reference_pose_policy_events(owner, created_at desc);
alter table public.reference_pose_policy_events enable row level security;
revoke all on public.reference_pose_policy_events from public, anon, authenticated;

create or replace function public.reserve_reference_pose_analysis(p_owner uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_owner is null then raise exception 'INVALID_OWNER'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('reference-pose:' || p_owner::text, 0));
  if not public.is_hourly_test_exempt(p_owner) and (select count(*) from public.reference_pose_policy_events where owner = p_owner and created_at > now() - interval '1 hour') >= 3 then
    raise exception 'HOURLY_REFERENCE_LIMIT';
  end if;
  insert into public.reference_pose_policy_events(owner) values (p_owner);
end $$;
revoke all on function public.reserve_reference_pose_analysis(uuid) from public, anon, authenticated;
grant execute on function public.reserve_reference_pose_analysis(uuid) to service_role;

create or replace function public.hourly_usage_status(p_owner uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'exempt', public.is_hourly_test_exempt(p_owner),
    'generation', (select pg_catalog.jsonb_build_object('used', count(*), 'nextAt', min(created_at) + interval '1 hour') from public.generation_policy_events where owner = p_owner and event_kind = 'initial' and created_at > now() - interval '1 hour'),
    'reference', (select pg_catalog.jsonb_build_object('used', count(*), 'nextAt', min(created_at) + interval '1 hour') from public.reference_pose_policy_events where owner = p_owner and created_at > now() - interval '1 hour')
  );
$$;
revoke all on function public.hourly_usage_status(uuid) from public, anon, authenticated;
grant execute on function public.hourly_usage_status(uuid) to service_role;
commit;
