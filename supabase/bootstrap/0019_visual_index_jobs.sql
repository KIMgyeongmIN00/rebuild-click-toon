-- Automatic visual indexing of new pose results (docs/rebuild/features/rag/automatic-indexing-plan.md).
-- Additive only. Requires 0013 (visual_embeddings, visual_embedding_sources) and 0016 (image_object_map).
--
-- * A trigger records one index job in the same transaction that moves a pose generation to done
--   (outbox). Concept and demo results are not recorded. The trigger never blocks completion:
--   any error inside it is caught and the generation still completes.
-- * Workers claim a job with a lease (claim_visual_index_job), store the vector only after
--   re-checking the current source under a lock (store_visual_index_result), and record retries
--   or terminal outcomes (finish_visual_index_job). A daily claim cap and a concurrency cap are
--   enforced inside the claim.
-- * The signed reaper publishes due jobs (take_visual_index_dispatch) and refreshes the corpus and
--   visibility of result vectors whose source visibility changed (reconcile_visual_result_embeddings).
-- Everything is service-role only. The application switch RAG_AUTO_INDEX decides whether any of
-- this is called; jobs recorded while it is off stay pending and resume when it is turned on.
begin;

create table public.visual_index_jobs (
  id uuid primary key default gen_random_uuid(),
  generation_id uuid not null references public.generations(id) on delete cascade,
  source_kind text not null default 'result' check (source_kind = 'result'),
  analysis_version integer not null check (analysis_version > 0),
  embedding_model text not null check (char_length(embedding_model) between 1 and 200),
  status text not null default 'pending' check (status in ('pending', 'processing', 'done', 'skipped', 'failed')),
  attempts integer not null default 0 check (attempts >= 0),
  lease_token uuid,
  lease_expires_at timestamptz,
  next_attempt_at timestamptz not null default now(),
  published_at timestamptz,
  last_error text check (last_error ~ '^[a-z0-9_]{1,80}$'),
  source_revision text check (char_length(source_revision) between 1 and 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (generation_id, source_kind, analysis_version, embedding_model),
  check ((status = 'processing') = (lease_token is not null and lease_expires_at is not null)),
  check ((status in ('done', 'skipped', 'failed')) = (completed_at is not null))
);

create index visual_index_jobs_due_idx on public.visual_index_jobs (next_attempt_at, created_at)
  where status in ('pending', 'processing');
create index visual_index_jobs_status_idx on public.visual_index_jobs (status, updated_at);

-- One row per service day (Asia/Seoul). Each claim reserves at most one analysis and one embedding call.
create table public.visual_index_daily_usage (
  day date primary key,
  claims integer not null default 0 check (claims >= 0)
);

alter table public.visual_index_jobs enable row level security;
alter table public.visual_index_daily_usage enable row level security;
revoke all on table public.visual_index_jobs, public.visual_index_daily_usage from public, anon, authenticated, service_role;
grant select on table public.visual_index_jobs, public.visual_index_daily_usage to service_role;

-- Outbox: the job row commits with the done transition. The model and analysis version are the
-- current defaults (lib/providers/models.ts EMBEDDING_MODEL_DEFAULT, scene-analysis.ts
-- SCENE_ANALYSIS_VERSION). Changing either needs a new migration that replaces this function.
create function public.record_visual_index_job() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  begin
    insert into public.visual_index_jobs (generation_id, analysis_version, embedding_model)
    values (new.id, 1, 'text-embedding-3-small')
    on conflict (generation_id, source_kind, analysis_version, embedding_model) do nothing;
  exception when others then
    -- Indexing must never turn a finished generation into a failed update.
    raise warning 'visual index job not recorded (%)', sqlstate;
  end;
  return null;
end;
$$;
revoke all on function public.record_visual_index_job() from public, anon, authenticated;

create trigger generations_record_visual_index_job
  after update of status on public.generations
  for each row
  when (new.status = 'done' and old.status is distinct from 'done'
    and new.kind = 'pose' and new.model is distinct from 'demo'
    and coalesce(new.result_path, '') <> '')
  execute function public.record_visual_index_job();

create function public.claim_visual_index_job(
  p_job uuid, p_lease_seconds integer, p_max_attempts integer, p_daily_limit integer, p_concurrency integer
)
returns table (claim_outcome text, claim_lease uuid, claim_generation uuid, claim_attempt integer)
language plpgsql security definer set search_path = '' as $$
declare
  v_job public.visual_index_jobs%rowtype;
  v_day date := (pg_catalog.now() at time zone 'Asia/Seoul')::date;
  v_live integer;
  v_token uuid := pg_catalog.gen_random_uuid();
begin
  if p_job is null or p_lease_seconds is null or p_lease_seconds not between 30 and 900
    or p_max_attempts is null or p_max_attempts not between 1 and 10
    or p_daily_limit is null or p_daily_limit not between 0 and 10000
    or p_concurrency is null or p_concurrency not between 1 and 4 then
    raise exception 'invalid visual index claim arguments' using errcode = '22023';
  end if;
  -- Serialize claims so the concurrency count cannot be raced past.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('public.claim_visual_index_job'));

  select * into v_job from public.visual_index_jobs j where j.id = p_job for update;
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
    update public.visual_index_jobs j
    set status = 'failed', lease_token = null, lease_expires_at = null, completed_at = pg_catalog.now(),
      updated_at = pg_catalog.now(),
      last_error = case when v_job.status = 'processing' then 'lease_expired' else coalesce(v_job.last_error, 'attempts_exhausted') end
    where j.id = p_job;
    return query select 'exhausted'::text, null::uuid, null::uuid, null::integer; return;
  end if;

  select count(*) into v_live from public.visual_index_jobs j
  where j.status = 'processing' and j.lease_expires_at > pg_catalog.now() and j.id <> p_job;
  if v_live >= p_concurrency then
    return query select 'concurrency'::text, null::uuid, null::uuid, null::integer; return;
  end if;

  insert into public.visual_index_daily_usage (day, claims) values (v_day, 0) on conflict (day) do nothing;
  update public.visual_index_daily_usage u set claims = u.claims + 1
  where u.day = v_day and u.claims < p_daily_limit;
  if not found then
    return query select 'daily_cap'::text, null::uuid, null::uuid, null::integer; return;
  end if;

  update public.visual_index_jobs j
  set status = 'processing', attempts = j.attempts + 1, lease_token = v_token,
    lease_expires_at = pg_catalog.now() + pg_catalog.make_interval(secs => p_lease_seconds),
    updated_at = pg_catalog.now()
  where j.id = p_job;
  return query select 'claimed'::text, v_token, v_job.generation_id, v_job.attempts + 1;
end;
$$;

-- retry: back to pending (or failed once attempts reach the cap). skipped / failed: terminal.
create function public.finish_visual_index_job(
  p_job uuid, p_lease uuid, p_outcome text, p_reason text, p_retry_seconds integer, p_max_attempts integer
)
returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if p_outcome is null or p_outcome not in ('retry', 'skipped', 'failed')
    or p_reason is null or p_reason !~ '^[a-z0-9_]{1,80}$'
    or p_retry_seconds is null or p_retry_seconds not between 0 and 604800
    or p_max_attempts is null or p_max_attempts not between 1 and 10 then
    raise exception 'invalid visual index finish arguments' using errcode = '22023';
  end if;
  update public.visual_index_jobs j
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

-- Stores the vector only while the lease is held and the source is still the same finished
-- result, file revision and owner. Corpus and visibility come from the current source row,
-- read while the generation row is locked against a concurrent visibility change.
create function public.store_visual_index_result(
  p_job uuid, p_lease uuid, p_source_path text, p_owner uuid, p_revision text,
  p_analysis_version integer, p_analysis jsonb, p_model text, p_embedding extensions.vector
)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_job public.visual_index_jobs%rowtype;
  v_corpus text;
  v_visibility text;
begin
  select * into v_job from public.visual_index_jobs j
  where j.id = p_job and j.status = 'processing' and j.lease_token = p_lease
  for update;
  if not found then return 'lease_lost'; end if;
  if v_job.analysis_version is distinct from p_analysis_version or v_job.embedding_model is distinct from p_model
    or p_analysis is null or pg_catalog.jsonb_typeof(p_analysis) <> 'object'
    or p_embedding is null or extensions.vector_dims(p_embedding) <> 1536 or extensions.vector_norm(p_embedding) <= 0 then
    raise exception 'invalid visual index result' using errcode = '22023';
  end if;

  perform 1 from public.generations g
  where g.id = v_job.generation_id and g.owner = p_owner and g.status = 'done' and g.result_path = p_source_path
  for share;
  if found then
    select s.corpus, s.visibility into v_corpus, v_visibility
    from public.visual_embedding_sources s
    where s.source_kind = 'result' and s.source_id = v_job.generation_id
      and s.source_path = p_source_path and s.owner_id = p_owner;
  end if;
  if v_corpus is null or not exists (
    select 1 from public.image_object_map m
    where m.source_bucket = 'results' and m.source_path = p_source_path
      and m.copy_state = 'verified' and m.r2_key = p_revision
  ) then
    update public.visual_index_jobs j
    set status = 'skipped', last_error = 'source_changed', lease_token = null, lease_expires_at = null,
      published_at = null, completed_at = pg_catalog.now(), updated_at = pg_catalog.now()
    where j.id = p_job;
    return 'stale';
  end if;

  insert into public.visual_embeddings
    (source_kind, source_id, source_path, owner_id, corpus, visibility, analysis_version, analysis_json, embedding_model, embedding)
  values ('result', v_job.generation_id, p_source_path, p_owner, v_corpus, v_visibility, p_analysis_version, p_analysis, p_model, p_embedding)
  on conflict (source_kind, source_id, embedding_model) do update
  set source_path = excluded.source_path, owner_id = excluded.owner_id, corpus = excluded.corpus,
    visibility = excluded.visibility, analysis_version = excluded.analysis_version,
    analysis_json = excluded.analysis_json, embedding = excluded.embedding
  -- Never replace a vector written by a newer analysis contract.
  where public.visual_embeddings.analysis_version <= excluded.analysis_version;

  update public.visual_index_jobs j
  set status = 'done', source_revision = p_revision, last_error = null, lease_token = null, lease_expires_at = null,
    published_at = null, completed_at = pg_catalog.now(), updated_at = pg_catalog.now()
  where j.id = p_job;
  return 'stored';
end;
$$;

-- Marks up to the free concurrency slots of due jobs as published and returns them. A job
-- published but never claimed (lost message, publish error, switch turned off) becomes due
-- again after p_republish_seconds. Returns nothing once today's claim cap is used up.
create function public.take_visual_index_dispatch(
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
    or p_daily_limit is null or p_daily_limit not between 0 and 10000
    or p_republish_seconds is null or p_republish_seconds not between 60 and 86400 then
    raise exception 'invalid visual index dispatch arguments' using errcode = '22023';
  end if;
  select coalesce(max(u.claims), 0) into v_used from public.visual_index_daily_usage u
  where u.day = (pg_catalog.now() at time zone 'Asia/Seoul')::date;
  select p_concurrency - count(*) into v_free from public.visual_index_jobs j
  where j.status = 'processing' and j.lease_expires_at > pg_catalog.now();
  v_free := least(v_free, p_daily_limit - v_used);
  if v_free <= 0 then return; end if;

  with due as (
    select j.id from public.visual_index_jobs j
    where ((j.status = 'pending' and j.next_attempt_at <= pg_catalog.now())
        or (j.status = 'processing' and j.lease_expires_at <= pg_catalog.now()))
      and (j.published_at is null
        or j.published_at <= pg_catalog.now() - pg_catalog.make_interval(secs => p_republish_seconds))
    order by j.next_attempt_at, j.created_at, j.id
    limit v_free
    for update skip locked
  ), marked as (
    update public.visual_index_jobs j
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

-- Visibility-only changes need no new analysis: copy the current corpus and visibility onto the
-- same result file. Vectors that no longer match their source stay out of search until then.
create function public.reconcile_visual_result_embeddings(p_model text, p_version integer, p_limit integer)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_count integer;
begin
  if p_limit is null or p_limit not between 1 and 1000 then
    raise exception 'invalid reconcile arguments' using errcode = '22023';
  end if;
  with stale as (
    select e.id, s.corpus, s.visibility
    from public.visual_embeddings e
    join public.visual_embedding_sources s
      on s.source_kind = e.source_kind and s.source_id = e.source_id
      and s.source_path = e.source_path and s.owner_id = e.owner_id
    where e.source_kind = 'result' and s.source_kind = 'result'
      and e.embedding_model = p_model and e.analysis_version = p_version
      and (s.corpus, s.visibility) is distinct from (e.corpus, e.visibility)
    order by e.id
    limit p_limit
  )
  update public.visual_embeddings e set corpus = stale.corpus, visibility = stale.visibility
  from stale where e.id = stale.id;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Operator counters: no identifiers, only states and reasons.
create function public.visual_index_job_summary()
returns table (status text, last_error text, jobs bigint, oldest_created_at timestamptz, attempts bigint)
language sql stable security definer set search_path = '' as $$
  select j.status, j.last_error, count(*), min(j.created_at), sum(j.attempts)::bigint
  from public.visual_index_jobs j
  group by j.status, j.last_error
  order by j.status, j.last_error;
$$;

revoke all on function public.claim_visual_index_job(uuid, integer, integer, integer, integer) from public, anon, authenticated;
revoke all on function public.finish_visual_index_job(uuid, uuid, text, text, integer, integer) from public, anon, authenticated;
revoke all on function public.store_visual_index_result(uuid, uuid, text, uuid, text, integer, jsonb, text, extensions.vector) from public, anon, authenticated;
revoke all on function public.take_visual_index_dispatch(integer, integer, integer) from public, anon, authenticated;
revoke all on function public.reconcile_visual_result_embeddings(text, integer, integer) from public, anon, authenticated;
revoke all on function public.visual_index_job_summary() from public, anon, authenticated;
grant execute on function public.claim_visual_index_job(uuid, integer, integer, integer, integer) to service_role;
grant execute on function public.finish_visual_index_job(uuid, uuid, text, text, integer, integer) to service_role;
grant execute on function public.store_visual_index_result(uuid, uuid, text, uuid, text, integer, jsonb, text, extensions.vector) to service_role;
grant execute on function public.take_visual_index_dispatch(integer, integer, integer) to service_role;
grant execute on function public.reconcile_visual_result_embeddings(text, integer, integer) to service_role;
grant execute on function public.visual_index_job_summary() to service_role;

commit;
