-- Rebuild DB only; do not apply to the legacy service. Run in one transaction.
-- Pose and concept initial generations share a rolling 60-minute limit.
begin;

alter table public.generations add column input_snapshot_required boolean not null default false;

create table public.generation_policy_events (
  generation_id uuid primary key,
  owner uuid not null references auth.users(id) on delete cascade,
  root_id uuid not null,
  event_kind text not null check (event_kind in ('initial', 'quality_retry')),
  idempotency_key text,
  character_snapshot jsonb,
  created_at timestamptz not null default now()
);
create index generation_policy_events_rate_idx on public.generation_policy_events(owner, created_at desc) where event_kind = 'initial';
create index generation_policy_events_root_idx on public.generation_policy_events(owner, root_id);
create unique index generation_policy_events_owner_key_idx on public.generation_policy_events(owner, idempotency_key) where idempotency_key is not null;
alter table public.generation_policy_events enable row level security;
revoke all on public.generation_policy_events from public, anon, authenticated;
grant all on public.generation_policy_events to service_role;

-- Existing inputs cannot be reconstructed with certainty. Preserve their rate
-- history but disallow quality retries until a new snapshot exists.
insert into public.generation_policy_events(generation_id, owner, root_id, event_kind, idempotency_key, created_at)
select id, owner, id, 'initial', idempotency_key, created_at from public.generations;

create function public.generation_character_snapshot(p_owner uuid, p_ids uuid[])
returns jsonb language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'id', c.id, 'name', c.name, 'ref_path', c.ref_path, 'meta', c.meta, 'deleted_at', c.deleted_at
  ) order by x.ord)
  from pg_catalog.unnest(p_ids) with ordinality as x(id, ord)
  join public.characters c on c.id = x.id and c.owner = p_owner;
$$;
revoke all on function public.generation_character_snapshot(uuid,uuid[]) from public, anon, authenticated;

create or replace function public.enqueue_metered_generation(
  p_character_id uuid, p_provider text, p_pose jsonb, p_render_path text,
  p_extra_prompt text, p_idempotency_key text, p_owner uuid, p_kind text,
  p_character_ids uuid[] default null, p_figure_layout jsonb default null,
  p_unlimited boolean default false
) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_ids uuid[]; v_snapshot jsonb;
begin
  if p_owner is null or p_kind not in ('pose','concept') or p_unlimited is distinct from true
    then raise exception 'INVALID_BETA_GENERATION'; end if;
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
  if (select count(*) from public.generation_policy_events where owner = p_owner and event_kind = 'initial' and created_at > pg_catalog.now() - interval '1 hour') >= 3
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
  insert into public.generation_characters (generation_id, character_id, owner, sort)
    select v_id, ids.id, p_owner, (ids.ord-1)::integer from pg_catalog.unnest(v_ids) with ordinality as ids(id,ord);
  insert into public.job_outbox (generation_id, payload) values (v_id, pg_catalog.jsonb_build_object('generationId', v_id));
  insert into public.generation_policy_events(generation_id, owner, root_id, event_kind, idempotency_key, character_snapshot)
    values (v_id, p_owner, v_id, 'initial', p_idempotency_key, v_snapshot);
  return v_id;
end $$;

create function public.enqueue_quality_retry(p_owner uuid, p_generation_id uuid, p_idempotency_key text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_source public.generations%rowtype; v_event public.generation_policy_events%rowtype;
  v_id uuid; v_ids uuid[]; v_snapshot jsonb;
begin
  if p_owner is null or p_generation_id is null or nullif(p_idempotency_key, '') is null then raise exception 'INVALID_RETRY_REQUEST'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_owner::text, 0));
  select * into v_event from public.generation_policy_events where owner = p_owner and generation_id = p_generation_id;
  if not found then raise exception 'RETRY_NOT_FOUND'; end if;
  select generation_id into v_id from public.generation_policy_events
    where owner = p_owner and idempotency_key = p_idempotency_key and event_kind = 'quality_retry' and root_id = v_event.root_id;
  if v_id is not null then
    if not exists (select 1 from public.generations where id = v_id and owner = p_owner) then raise exception 'IDEMPOTENCY_TARGET_DELETED'; end if;
    return v_id;
  end if;
  if exists (select 1 from public.generation_policy_events where owner = p_owner and idempotency_key = p_idempotency_key) then raise exception 'IDEMPOTENCY_KEY_CONFLICT'; end if;
  select * into v_source from public.generations where id = p_generation_id and owner = p_owner;
  if not found then raise exception 'RETRY_NOT_FOUND'; end if;
  if v_source.status <> 'done' then raise exception 'RETRY_SOURCE_NOT_DONE'; end if;
  if v_event.character_snapshot is null then raise exception 'RETRY_SNAPSHOT_UNAVAILABLE'; end if;
  if exists (select 1 from public.generations where owner = p_owner and status in ('queued','processing')) then raise exception 'GENERATION_IN_PROGRESS'; end if;
  if (select count(*) from public.generation_policy_events where owner = p_owner and root_id = v_event.root_id and event_kind = 'quality_retry') >= 2 then raise exception 'RETRY_LIMIT_REACHED'; end if;
  select pg_catalog.array_agg(character_id order by sort, character_id) into v_ids from public.generation_characters where generation_id = p_generation_id and owner = p_owner;
  perform 1 from public.characters where owner = p_owner and id = any(v_ids) order by id for share;
  v_snapshot := public.generation_character_snapshot(p_owner, v_ids);
  if v_snapshot is distinct from v_event.character_snapshot then raise exception 'RETRY_INPUT_CHANGED'; end if;
  insert into public.generations (character_id, owner, provider, pose, render_path, extra_prompt, idempotency_key, status, kind, figure_layout, input_snapshot_required)
    values (v_source.character_id, p_owner, v_source.provider, v_source.pose, v_source.render_path, v_source.extra_prompt,
      p_idempotency_key, 'queued', v_source.kind, v_source.figure_layout, true) returning id into v_id;
  insert into public.generation_characters (generation_id, character_id, owner, sort)
    select v_id, character_id, owner, sort from public.generation_characters where generation_id = p_generation_id and owner = p_owner;
  insert into public.job_outbox (generation_id, payload) values (v_id, pg_catalog.jsonb_build_object('generationId', v_id));
  insert into public.generation_policy_events(generation_id, owner, root_id, event_kind, idempotency_key, character_snapshot)
    values (v_id, p_owner, v_event.root_id, 'quality_retry', p_idempotency_key, v_event.character_snapshot);
  return v_id;
end $$;
revoke all on function public.enqueue_quality_retry(uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.enqueue_quality_retry(uuid,uuid,text) to service_role;
commit;
