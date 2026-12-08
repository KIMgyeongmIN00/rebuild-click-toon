-- Photo-pose example retrieval (docs/rebuild/features/photo-pose/2026-12-08-pose-example-rag-plan.md).
-- Additive only. Requires 0013 (pgvector) and 0019 is not required (separate job table and trigger).
--
-- * pose_examples holds vectors of pose descriptions together with the pose values themselves, in the
--   photo estimate's format (lib/rag/pose-example-summary.ts). Two sources:
--     seed   reviewed examples written by scripts/backfill-pose-example-seeds.mjs (shared corpus);
--     result one example per figure of a finished pose generation, written by the job below.
--   Pose vectors never share a table or a search with the image vectors of visual_embeddings.
-- * A trigger records one pose example job in the same transaction that moves a pose generation to
--   done, next to (and independent of) the 0019 image index job. Its claim, retry, daily cap and
--   finish are its own, so a failure in one never repeats the other's paid call.
-- * Search (match_pose_examples) re-checks each result example's generation at query time: public
--   works (the 0013 rule) are shared, private works only reach their owner, deleted or unfinished
--   works and disabled seeds never appear. Deleting a generation or an account deletes its examples.
-- Everything is service-role only. The application switch RAG_AUTO_INDEX decides whether jobs are
-- processed; PHOTO_POSE_RAG decides whether the photo route searches.
begin;

create table public.pose_examples (
  id uuid primary key default gen_random_uuid(),
  source_kind text not null check (source_kind in ('seed', 'result')),
  seed_key text check (seed_key ~ '^[a-z]+:[a-z0-9_]{1,80}$'),
  generation_id uuid references public.generations(id) on delete cascade,
  figure_index integer check (figure_index between 0 and 2),
  owner_id uuid references auth.users(id) on delete cascade,
  enabled boolean not null default true,
  -- Rig, coordinate contract (figure-frame directions and semantic degrees) and summary template.
  rig_version text not null check (char_length(rig_version) between 1 and 80),
  pose_contract text not null check (char_length(pose_contract) between 1 and 80),
  summary_version integer not null check (summary_version > 0),
  summary text not null check (char_length(summary) between 1 and 2000),
  pose_signature text not null check (pose_signature ~ '^[0-9a-f]{64}$'),
  pose_json jsonb not null check (jsonb_typeof(pose_json) = 'object'),
  embedding_model text not null check (char_length(embedding_model) between 1 and 200),
  embedding extensions.vector(1536) not null check (extensions.vector_norm(embedding) > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    (source_kind = 'seed' and seed_key is not null and generation_id is null and figure_index is null and owner_id is null)
    or (source_kind = 'result' and seed_key is null and generation_id is not null and figure_index is not null and owner_id is not null)
  )
);

create unique index pose_examples_seed_key_idx on public.pose_examples (seed_key, summary_version, embedding_model)
  where source_kind = 'seed';
create unique index pose_examples_result_key_idx on public.pose_examples (generation_id, figure_index, summary_version, embedding_model)
  where source_kind = 'result';
create index pose_examples_signature_idx on public.pose_examples (pose_signature, summary_version, embedding_model);
create index pose_examples_owner_idx on public.pose_examples (owner_id) where owner_id is not null;

create table public.pose_example_jobs (
  id uuid primary key default gen_random_uuid(),
  generation_id uuid not null references public.generations(id) on delete cascade,
  summary_version integer not null check (summary_version > 0),
  embedding_model text not null check (char_length(embedding_model) between 1 and 200),
  status text not null default 'pending' check (status in ('pending', 'processing', 'done', 'skipped', 'failed')),
  attempts integer not null default 0 check (attempts >= 0),
  lease_token uuid,
  lease_expires_at timestamptz,
  next_attempt_at timestamptz not null default now(),
  published_at timestamptz,
  last_error text check (last_error ~ '^[a-z0-9_]{1,80}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (generation_id, summary_version, embedding_model),
  check ((status = 'processing') = (lease_token is not null and lease_expires_at is not null)),
  check ((status in ('done', 'skipped', 'failed')) = (completed_at is not null))
);

create index pose_example_jobs_due_idx on public.pose_example_jobs (next_attempt_at, created_at)
  where status in ('pending', 'processing');
create index pose_example_jobs_status_idx on public.pose_example_jobs (status, updated_at);

-- One row per service day (Asia/Seoul). Each claim allows at most one embedding call per figure.
create table public.pose_example_daily_usage (
  day date primary key,
  claims integer not null default 0 check (claims >= 0)
);

alter table public.pose_examples enable row level security;
alter table public.pose_example_jobs enable row level security;
alter table public.pose_example_daily_usage enable row level security;
-- Supabase grants new tables to service_role by default: take writes back, reads stay for the app.
revoke all on table public.pose_examples, public.pose_example_jobs, public.pose_example_daily_usage
  from public, anon, authenticated, service_role;
grant select on table public.pose_examples, public.pose_example_jobs, public.pose_example_daily_usage to service_role;

-- Outbox. Summary version and model are the current defaults (lib/rag/pose-example-summary.ts
-- POSE_SUMMARY_VERSION, lib/providers/models.ts EMBEDDING_MODEL_DEFAULT); changing either needs a
-- new migration that replaces this function.
create function public.record_pose_example_job() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  begin
    insert into public.pose_example_jobs (generation_id, summary_version, embedding_model)
    values (new.id, 1, 'text-embedding-3-small')
    on conflict (generation_id, summary_version, embedding_model) do nothing;
  exception when others then
    -- Recording an example must never turn a finished generation into a failed update.
    raise warning 'pose example job not recorded (%)', sqlstate;
  end;
  return null;
end;
$$;
revoke all on function public.record_pose_example_job() from public, anon, authenticated;

create trigger generations_record_pose_example_job
  after update of status on public.generations
  for each row
  when (new.status = 'done' and old.status is distinct from 'done'
    and new.kind = 'pose' and new.model is distinct from 'demo'
    and coalesce(new.result_path, '') <> '')
  execute function public.record_pose_example_job();

create function public.claim_pose_example_job(
  p_job uuid, p_lease_seconds integer, p_max_attempts integer, p_daily_limit integer, p_concurrency integer
)
returns table (claim_outcome text, claim_lease uuid, claim_generation uuid, claim_attempt integer)
language plpgsql security definer set search_path = '' as $$
declare
  v_job public.pose_example_jobs%rowtype;
  v_day date := (pg_catalog.now() at time zone 'Asia/Seoul')::date;
  v_live integer;
  v_token uuid := pg_catalog.gen_random_uuid();
begin
  if p_job is null or p_lease_seconds is null or p_lease_seconds not between 30 and 900
    or p_max_attempts is null or p_max_attempts not between 1 and 10
    or p_daily_limit is null or p_daily_limit not between 0 and 100000
    or p_concurrency is null or p_concurrency not between 1 and 4 then
    raise exception 'invalid pose example claim arguments' using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('public.claim_pose_example_job'));

  select * into v_job from public.pose_example_jobs j where j.id = p_job for update;
  if not found then
    return query select 'missing'::text, null::uuid, null::uuid, null::integer; return;
  end if;
  if v_job.status in ('done', 'skipped', 'failed') then
    return query select 'finished'::text, null::uuid, null::uuid, null::integer; return;
  end if;
  if v_job.status = 'processing' and v_job.lease_expires_at > pg_catalog.now() then
    return query select 'busy'::text, null::uuid, null::uuid, null::integer; return;
  end if;
  if v_job.status = 'pending' and v_job.next_attempt_at > pg_catalog.now() then
    return query select 'not_due'::text, null::uuid, null::uuid, null::integer; return;
  end if;
  if v_job.attempts >= p_max_attempts then
    update public.pose_example_jobs j
    set status = 'failed', lease_token = null, lease_expires_at = null, completed_at = pg_catalog.now(),
      updated_at = pg_catalog.now(),
      last_error = case when v_job.status = 'processing' then 'lease_expired' else coalesce(v_job.last_error, 'attempts_exhausted') end
    where j.id = p_job;
    return query select 'exhausted'::text, null::uuid, null::uuid, null::integer; return;
  end if;

  select count(*) into v_live from public.pose_example_jobs j
  where j.status = 'processing' and j.lease_expires_at > pg_catalog.now() and j.id <> p_job;
  if v_live >= p_concurrency then
    return query select 'concurrency'::text, null::uuid, null::uuid, null::integer; return;
  end if;

  insert into public.pose_example_daily_usage (day, claims) values (v_day, 0) on conflict (day) do nothing;
  update public.pose_example_daily_usage u set claims = u.claims + 1
  where u.day = v_day and u.claims < p_daily_limit;
  if not found then
    return query select 'daily_cap'::text, null::uuid, null::uuid, null::integer; return;
  end if;

  update public.pose_example_jobs j
  set status = 'processing', attempts = j.attempts + 1, lease_token = v_token,
    lease_expires_at = pg_catalog.now() + pg_catalog.make_interval(secs => p_lease_seconds),
    updated_at = pg_catalog.now()
  where j.id = p_job;
  return query select 'claimed'::text, v_token, v_job.generation_id, v_job.attempts + 1;
end;
$$;

create function public.finish_pose_example_job(
  p_job uuid, p_lease uuid, p_outcome text, p_reason text, p_retry_seconds integer, p_max_attempts integer
)
returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if p_outcome is null or p_outcome not in ('retry', 'skipped', 'failed')
    or p_reason is null or p_reason !~ '^[a-z0-9_]{1,80}$'
    or p_retry_seconds is null or p_retry_seconds not between 0 and 604800
    or p_max_attempts is null or p_max_attempts not between 1 and 10 then
    raise exception 'invalid pose example finish arguments' using errcode = '22023';
  end if;
  update public.pose_example_jobs j
  set status = case
      when p_outcome = 'retry' and j.attempts < p_max_attempts then 'pending'
      when p_outcome = 'retry' then 'failed'
      else p_outcome end,
    next_attempt_at = case when p_outcome = 'retry'
      then pg_catalog.now() + pg_catalog.make_interval(secs => p_retry_seconds) else j.next_attempt_at end,
    completed_at = case when p_outcome = 'retry' and j.attempts < p_max_attempts then null else pg_catalog.now() end,
    lease_token = null, lease_expires_at = null, published_at = null,
    last_error = p_reason, updated_at = pg_catalog.now()
  where j.id = p_job and j.status = 'processing' and j.lease_token = p_lease;
  return found;
end;
$$;

-- Stores the figures of one generation under the lease, after re-checking that it is still the same
-- owner's finished pose generation. A figure whose signature already exists among the seeds or the
-- owner's examples is a near-duplicate and is not stored. Each item:
-- {"figure_index": 0, "summary": "...", "signature": "<64 hex>", "pose": {...}, "embedding": "[...]"}.
create function public.store_pose_examples(
  p_job uuid, p_lease uuid, p_owner uuid, p_summary_version integer, p_rig_version text, p_contract text,
  p_model text, p_examples jsonb
)
returns table (store_outcome text, stored integer, duplicates integer)
language plpgsql security definer set search_path = '' as $$
declare
  v_job public.pose_example_jobs%rowtype;
  v_item jsonb;
  v_index integer;
  v_signature text;
  v_stored integer := 0;
  v_duplicates integer := 0;
begin
  select * into v_job from public.pose_example_jobs j
  where j.id = p_job and j.status = 'processing' and j.lease_token = p_lease
  for update;
  if not found then
    return query select 'lease_lost'::text, 0, 0; return;
  end if;
  if v_job.summary_version is distinct from p_summary_version or v_job.embedding_model is distinct from p_model
    or p_owner is null or p_rig_version is null or p_contract is null
    or p_examples is null or pg_catalog.jsonb_typeof(p_examples) <> 'array'
    or pg_catalog.jsonb_array_length(p_examples) not between 1 and 3 then
    raise exception 'invalid pose example result' using errcode = '22023';
  end if;

  perform 1 from public.generations g
  where g.id = v_job.generation_id and g.owner = p_owner and g.status = 'done' and g.kind = 'pose'
    and g.model is distinct from 'demo' and coalesce(g.result_path, '') <> ''
  for share;
  if not found then
    update public.pose_example_jobs j
    set status = 'skipped', last_error = 'source_changed', lease_token = null, lease_expires_at = null,
      published_at = null, completed_at = pg_catalog.now(), updated_at = pg_catalog.now()
    where j.id = p_job;
    return query select 'stale'::text, 0, 0; return;
  end if;

  for v_item in select value from pg_catalog.jsonb_array_elements(p_examples) loop
    v_index := (v_item->>'figure_index')::integer;
    v_signature := v_item->>'signature';
    if v_index is null or v_signature is null or v_signature !~ '^[0-9a-f]{64}$' then
      raise exception 'invalid pose example item' using errcode = '22023';
    end if;
    -- Each statement sees the rows the previous iterations inserted, so two equal figures store once.
    if exists (
      select 1 from public.pose_examples e
      where e.pose_signature = v_signature and e.summary_version = p_summary_version
        and e.embedding_model = p_model and e.enabled
        and (e.source_kind = 'seed' or e.owner_id = p_owner)
        and not (e.source_kind = 'result' and e.generation_id = v_job.generation_id and e.figure_index = v_index)
    ) then
      v_duplicates := v_duplicates + 1;
      continue;
    end if;
    insert into public.pose_examples
      (source_kind, generation_id, figure_index, owner_id, rig_version, pose_contract, summary_version, summary,
       pose_signature, pose_json, embedding_model, embedding)
    values ('result', v_job.generation_id, v_index, p_owner, p_rig_version, p_contract, p_summary_version,
      v_item->>'summary', v_signature, v_item->'pose', p_model, (v_item->>'embedding')::extensions.vector)
    on conflict (generation_id, figure_index, summary_version, embedding_model) where source_kind = 'result'
    do update set owner_id = excluded.owner_id, rig_version = excluded.rig_version, pose_contract = excluded.pose_contract,
      summary = excluded.summary, pose_signature = excluded.pose_signature, pose_json = excluded.pose_json,
      embedding = excluded.embedding, enabled = true, updated_at = pg_catalog.now();
    v_stored := v_stored + 1;
  end loop;

  update public.pose_example_jobs j
  set status = 'done', last_error = null, lease_token = null, lease_expires_at = null,
    published_at = null, completed_at = pg_catalog.now(), updated_at = pg_catalog.now()
  where j.id = p_job;
  return query select 'stored'::text, v_stored, v_duplicates;
end;
$$;

create function public.take_pose_example_dispatch(
  p_concurrency integer, p_daily_limit integer, p_republish_seconds integer
)
returns table (job_id uuid, dispatch_stamp bigint)
language plpgsql security definer set search_path = '' as $$
declare
  v_free integer;
  v_used integer;
  v_ids uuid[];
  v_stamps bigint[];
begin
  if p_concurrency is null or p_concurrency not between 1 and 4
    or p_daily_limit is null or p_daily_limit not between 0 and 100000
    or p_republish_seconds is null or p_republish_seconds not between 60 and 86400 then
    raise exception 'invalid pose example dispatch arguments' using errcode = '22023';
  end if;
  select coalesce(max(u.claims), 0) into v_used from public.pose_example_daily_usage u
  where u.day = (pg_catalog.now() at time zone 'Asia/Seoul')::date;
  select p_concurrency - count(*) into v_free from public.pose_example_jobs j
  where j.status = 'processing' and j.lease_expires_at > pg_catalog.now();
  v_free := least(v_free, p_daily_limit - v_used);
  if v_free <= 0 then return; end if;

  with due as (
    select j.id from public.pose_example_jobs j
    where ((j.status = 'pending' and j.next_attempt_at <= pg_catalog.now())
        or (j.status = 'processing' and j.lease_expires_at <= pg_catalog.now()))
      and (j.published_at is null
        or j.published_at <= pg_catalog.now() - pg_catalog.make_interval(secs => p_republish_seconds))
    order by j.next_attempt_at, j.created_at, j.id
    limit v_free
    for update skip locked
  ), marked as (
    update public.pose_example_jobs j
    set published_at = pg_catalog.now(), updated_at = pg_catalog.now()
    from due where j.id = due.id
    returning j.id, j.published_at
  )
  select coalesce(array_agg(m.id order by m.id), '{}'), coalesce(array_agg((extract(epoch from m.published_at) * 1000)::bigint order by m.id), '{}')
  into v_ids, v_stamps
  from marked m;

  return query select u.id, u.stamp from unnest(v_ids, v_stamps) as u(id, stamp);
end;
$$;

create function public.pose_example_job_summary()
returns table (status text, last_error text, jobs bigint, oldest_created_at timestamptz, attempts bigint)
language sql stable security definer set search_path = '' as $$
  select j.status, j.last_error, count(*), min(j.created_at), sum(j.attempts)::bigint
  from public.pose_example_jobs j
  group by j.status, j.last_error
  order by j.status, j.last_error;
$$;

-- Seeds come from code (lib/pose/pose-example-seeds.ts) through the seed script only.
create function public.store_pose_example_seed(
  p_key text, p_summary_version integer, p_rig_version text, p_contract text, p_model text,
  p_summary text, p_signature text, p_pose jsonb, p_embedding extensions.vector
)
returns text
language plpgsql security definer set search_path = '' as $$
begin
  if p_key is null or p_key !~ '^[a-z]+:[a-z0-9_]{1,80}$' or p_summary_version is null or p_summary_version <= 0
    or p_model is null or p_embedding is null or extensions.vector_dims(p_embedding) <> 1536 then
    raise exception 'invalid pose example seed' using errcode = '22023';
  end if;
  insert into public.pose_examples
    (source_kind, seed_key, rig_version, pose_contract, summary_version, summary, pose_signature, pose_json, embedding_model, embedding)
  values ('seed', p_key, p_rig_version, p_contract, p_summary_version, p_summary, p_signature, p_pose, p_model, p_embedding)
  on conflict (seed_key, summary_version, embedding_model) where source_kind = 'seed'
  do update set rig_version = excluded.rig_version, pose_contract = excluded.pose_contract, summary = excluded.summary,
    pose_signature = excluded.pose_signature, pose_json = excluded.pose_json, embedding = excluded.embedding,
    enabled = true, updated_at = pg_catalog.now();
  return 'stored';
end;
$$;

-- Seeds no longer in code stop being searched (kept for history, never deleted here).
create function public.disable_pose_example_seeds(p_keep text[], p_summary_version integer, p_model text)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_count integer;
begin
  if p_keep is null or p_summary_version is null or p_model is null then
    raise exception 'invalid pose example seed list' using errcode = '22023';
  end if;
  update public.pose_examples e set enabled = false, updated_at = pg_catalog.now()
  where e.source_kind = 'seed' and e.enabled and e.summary_version = p_summary_version
    and e.embedding_model = p_model and not (e.seed_key = any (p_keep));
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Nearest pose examples for one query. Seeds are shared. A result example counts only while its
-- generation is still the owner's finished pose work: public works (same rule as 0013's
-- visual_embedding_sources) are shared, private ones are returned only for p_owner.
create function public.match_pose_examples(
  p_query extensions.vector, p_owner uuid, p_model text, p_summary_version integer,
  p_rig_version text, p_contract text, p_match_count integer
)
returns table (example_id uuid, source_kind text, seed_key text, corpus text, pose_json jsonb, similarity double precision)
language sql stable security definer set search_path = '' as $$
  with query as materialized (
    select p_query as embedding
    where extensions.vector_dims(p_query) = 1536 and extensions.vector_norm(p_query) > 0
  )
  select e.id, e.source_kind, e.seed_key,
    case when e.source_kind = 'seed' or r.is_public then 'shared' else 'owner' end,
    e.pose_json, 1 - d.distance
  from public.pose_examples e
  left join lateral (
    select g.visibility <> 'private' or exists (
      select 1 from public.saved_poses s
      where s.result_generation_id = g.id and s.owner = g.owner
        and s.deleted_at is null and s.visibility = 'with_image'
    ) as is_public
    from public.generations g
    where e.source_kind = 'result' and g.id = e.generation_id and g.owner = e.owner_id
      and g.status = 'done' and g.kind = 'pose' and coalesce(g.result_path, '') <> ''
  ) r on true
  cross join query q
  cross join lateral (select e.embedding operator(extensions.<=>) q.embedding as distance) d
  where e.enabled and e.embedding_model = p_model and e.summary_version = p_summary_version
    and e.rig_version = p_rig_version and e.pose_contract = p_contract
    and (e.source_kind = 'seed' or r.is_public or (r.is_public is not null and e.owner_id = p_owner))
  order by d.distance, e.id
  limit least(greatest(coalesce(p_match_count, 8), 1), 20);
$$;

revoke all on function public.claim_pose_example_job(uuid, integer, integer, integer, integer) from public, anon, authenticated;
revoke all on function public.finish_pose_example_job(uuid, uuid, text, text, integer, integer) from public, anon, authenticated;
revoke all on function public.store_pose_examples(uuid, uuid, uuid, integer, text, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.take_pose_example_dispatch(integer, integer, integer) from public, anon, authenticated;
revoke all on function public.pose_example_job_summary() from public, anon, authenticated;
revoke all on function public.store_pose_example_seed(text, integer, text, text, text, text, text, jsonb, extensions.vector) from public, anon, authenticated;
revoke all on function public.disable_pose_example_seeds(text[], integer, text) from public, anon, authenticated;
revoke all on function public.match_pose_examples(extensions.vector, uuid, text, integer, text, text, integer) from public, anon, authenticated;
grant execute on function public.claim_pose_example_job(uuid, integer, integer, integer, integer) to service_role;
grant execute on function public.finish_pose_example_job(uuid, uuid, text, text, integer, integer) to service_role;
grant execute on function public.store_pose_examples(uuid, uuid, uuid, integer, text, text, text, jsonb) to service_role;
grant execute on function public.take_pose_example_dispatch(integer, integer, integer) to service_role;
grant execute on function public.pose_example_job_summary() to service_role;
grant execute on function public.store_pose_example_seed(text, integer, text, text, text, text, text, jsonb, extensions.vector) to service_role;
grant execute on function public.disable_pose_example_seeds(text[], integer, text) to service_role;
grant execute on function public.match_pose_examples(extensions.vector, uuid, text, integer, text, text, integer) to service_role;

commit;
