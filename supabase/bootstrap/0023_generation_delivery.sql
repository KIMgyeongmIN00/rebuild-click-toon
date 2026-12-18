-- Generation delivery: one active execution per job, result recovery and outbox publishing.
-- Additive only. Requires 0022 (generations.execution_id, execution_expires_at,
-- execution_result_path and fail_generation_atomic), whose rules this file relies on:
--   * the reaper skips a job while execution_expires_at is in the future,
--   * a job with execution_result_path set cannot be failed or reaped,
--   * a non-reap failure must name the current execution_id.
-- Nothing here refunds or fails a job; ending a job stays with 0022. Everything is
-- service-role only. The application switches GENERATION_EXECUTION_LEASE and
-- GENERATION_OUTBOX_PUBLISH decide whether any of this is called.
begin;

do $$
begin
  if (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'generations'
        and column_name in ('execution_id', 'execution_expires_at', 'execution_result_path')) <> 3 then
    raise exception 'REQUIRES_0022';
  end if;
end $$;

-- claimed: inputs are being read, no paid request yet. submitted: the paid request may have
-- been sent. reserved: a result path is reserved, the upload may be incomplete. stored: the
-- upload was confirmed. execution_output keeps what completion needs without a new request.
alter table public.generations
  add column execution_stage text check (execution_stage in ('claimed', 'submitted', 'reserved', 'stored')),
  add column execution_output jsonb;

-- mode is null on every row written before this file: those are never published by
-- claim_generation_publish. demo rows are never published or run as a paid job.
alter table public.job_outbox
  add column mode text check (mode in ('standard', 'quality_retry', 'demo')),
  add column publish_after timestamptz,
  add column lease_token uuid,
  add column lease_expires_at timestamptz,
  add column publish_round integer not null default 0 check (publish_round >= 0),
  add column message_id text check (char_length(message_id) between 1 and 200),
  add column delivery_expires_at timestamptz,
  add column last_error text check (last_error ~ '^[a-z0-9_]{1,80}$');
create unique index job_outbox_armed_generation_uidx on public.job_outbox (generation_id) where mode is not null;
create index job_outbox_message_idx on public.job_outbox (message_id) where message_id is not null;
create index job_outbox_due_idx on public.job_outbox (created_at) where mode in ('standard', 'quality_retry') and status in ('pending', 'sent');

-- One row per failed message reported by the queue. No headers, bodies or responses are kept.
create table public.job_delivery_failures (
  message_id text primary key check (char_length(message_id) between 1 and 200),
  outbox_id uuid references public.job_outbox(id) on delete set null,
  dlq_id text check (char_length(dlq_id) between 1 and 200),
  seen_count integer not null default 1 check (seen_count > 0),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
alter table public.job_delivery_failures enable row level security;
revoke all on table public.job_delivery_failures from public, anon, authenticated, service_role;
grant select on table public.job_delivery_failures to service_role;

-- Accepting a job and naming how it is published, in one transaction. The existing accept
-- functions are called, not replaced. Only the outbox row written by this transaction is armed,
-- so replaying an idempotency key never arms a job accepted before this file.
create function public.enqueue_generation_for_publish(
  p_character_id uuid, p_provider text, p_pose jsonb, p_render_path text,
  p_extra_prompt text, p_idempotency_key text, p_owner uuid, p_kind text,
  p_character_ids uuid[] default null, p_figure_layout jsonb default null,
  p_unlimited boolean default false
) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  v_id := public.enqueue_metered_generation(p_character_id, p_provider, p_pose, p_render_path,
    p_extra_prompt, p_idempotency_key, p_owner, p_kind, p_character_ids, p_figure_layout, p_unlimited);
  update public.job_outbox o
    set mode = case when p_unlimited is true then 'demo' else 'standard' end, publish_after = pg_catalog.now()
    where o.generation_id = v_id and o.mode is null and o.status = 'pending' and o.created_at = pg_catalog.now();
  return v_id;
end $$;
revoke all on function public.enqueue_generation_for_publish(uuid,text,jsonb,text,text,text,uuid,text,uuid[],jsonb,boolean) from public, anon, authenticated;
grant execute on function public.enqueue_generation_for_publish(uuid,text,jsonb,text,text,text,uuid,text,uuid[],jsonb,boolean) to service_role;

create function public.enqueue_quality_retry_for_publish(
  p_owner uuid, p_generation_id uuid, p_idempotency_key text, p_demo boolean default false
) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  v_id := public.enqueue_quality_retry(p_owner, p_generation_id, p_idempotency_key);
  update public.job_outbox o
    set mode = case when p_demo is true then 'demo' else 'quality_retry' end, publish_after = pg_catalog.now()
    where o.generation_id = v_id and o.mode is null and o.status = 'pending' and o.created_at = pg_catalog.now();
  return v_id;
end $$;
revoke all on function public.enqueue_quality_retry_for_publish(uuid,uuid,text,boolean) from public, anon, authenticated;
grant execute on function public.enqueue_quality_retry_for_publish(uuid,uuid,text,boolean) to service_role;

-- Leases armed jobs that still wait to start: never published, a publish whose outcome is
-- unknown (same round, so the queue deduplicates it), or a sent message whose delivery window
-- ended without a start (next round). The request route and the periodic publisher both use it.
create function public.claim_generation_publish(
  p_generation uuid default null, p_limit integer default 10, p_lease_seconds integer default 60
) returns table(outbox_id uuid, generation_id uuid, lease_token uuid, publish_round integer, attempts integer)
language plpgsql security definer set search_path = '' as $$
begin
  return query
  with due as (
    select o.id from public.job_outbox o
      join public.generations g on g.id = o.generation_id
    where o.mode in ('standard', 'quality_retry') and g.status = 'queued' and o.attempts < 6
      and (p_generation is null or o.generation_id = p_generation)
      and (o.lease_expires_at is null or o.lease_expires_at <= pg_catalog.now())
      and ((o.status = 'pending' and o.publish_after <= pg_catalog.now())
        or (o.status = 'sent' and o.delivery_expires_at <= pg_catalog.now()))
    order by o.created_at, o.id
    limit greatest(1, least(coalesce(p_limit, 10), 20))
    for update of o skip locked
  )
  update public.job_outbox o set
      lease_token = pg_catalog.gen_random_uuid(),
      lease_expires_at = pg_catalog.now() + pg_catalog.make_interval(secs => greatest(10, least(coalesce(p_lease_seconds, 60), 300))),
      attempts = o.attempts + 1,
      publish_round = o.publish_round + case when o.status = 'sent' then 1 else 0 end,
      status = 'pending'
    from due where o.id = due.id
    returning o.id, o.generation_id, o.lease_token, o.publish_round, o.attempts;
end $$;
revoke all on function public.claim_generation_publish(uuid,integer,integer) from public, anon, authenticated;
grant execute on function public.claim_generation_publish(uuid,integer,integer) to service_role;

-- sent is proof that the queue accepted the message, not that the job ran. While the delivery
-- window is open the reaper leaves the waiting job alone (0022 generation_reap_due).
create function public.finish_generation_publish(
  p_outbox uuid, p_token uuid, p_message_id text, p_delivery_seconds integer default 300
) returns boolean language plpgsql security definer set search_path = '' as $$
declare v_generation uuid; v_until timestamptz;
begin
  v_until := pg_catalog.now() + pg_catalog.make_interval(secs => greatest(60, least(coalesce(p_delivery_seconds, 300), 3600)));
  update public.job_outbox o set status = 'sent', sent_at = pg_catalog.now(), message_id = pg_catalog.left(p_message_id, 200),
      delivery_expires_at = v_until, lease_token = null, lease_expires_at = null, last_error = null
    where o.id = p_outbox and o.lease_token = p_token and o.status = 'pending'
    returning o.generation_id into v_generation;
  if v_generation is null then return false; end if;
  update public.generations g set execution_expires_at = v_until
    where g.id = v_generation and g.status = 'queued' and g.execution_id is null;
  return true;
end $$;
revoke all on function public.finish_generation_publish(uuid,uuid,text,integer) from public, anon, authenticated;
grant execute on function public.finish_generation_publish(uuid,uuid,text,integer) to service_role;

-- A publish that failed or whose response was lost. retry: the same round is published again
-- later. exhausted: the caller ends the job through 0022. stale: another publisher holds it.
create function public.retry_generation_publish(
  p_outbox uuid, p_token uuid, p_error text, p_retry_seconds integer default 30
) returns text language plpgsql security definer set search_path = '' as $$
declare v_attempts integer;
begin
  update public.job_outbox o set lease_token = null, lease_expires_at = null,
      last_error = case when p_error ~ '^[a-z0-9_]{1,80}$' then p_error else 'unknown' end,
      publish_after = pg_catalog.now() + pg_catalog.make_interval(secs => greatest(5, least(coalesce(p_retry_seconds, 30), 600))),
      status = case when o.attempts >= 6 then 'failed' else 'pending' end
    where o.id = p_outbox and o.lease_token = p_token and o.status = 'pending'
    returning o.attempts into v_attempts;
  if v_attempts is null then return 'stale'; end if;
  return case when v_attempts >= 6 then 'exhausted' else 'retry' end;
end $$;
revoke all on function public.retry_generation_publish(uuid,uuid,text,integer) from public, anon, authenticated;
grant execute on function public.retry_generation_publish(uuid,uuid,text,integer) to service_role;

-- The single gate in front of the paid request. Outcomes:
--   claimed   this call owns a new execution and may run the job
--   active    another execution holds the lease; do nothing
--   recover   a result path is reserved and its lease ended; verify the stored object, no new request
--   uncertain the paid request may have been sent and its lease ended; never sent again
--   released  (p_recover_only) an execution that never submitted was returned to queued
--   blocked   a demo job; never run as a paid job
--   finished, missing, queued (p_recover_only on a waiting job): nothing to do
-- p_adopt_legacy lets a queue retry resume a job claimed by the code that predates this file.
create function public.claim_generation_execution(
  p_generation uuid, p_lease_seconds integer default 960, p_adopt_legacy boolean default false,
  p_recover_only boolean default false
) returns table(outcome text, execution_id uuid, result_path text, output jsonb)
language plpgsql security definer set search_path = '' as $$
declare
  job public.generations%rowtype;
  v_new uuid := pg_catalog.gen_random_uuid();
  v_until timestamptz := pg_catalog.now() + pg_catalog.make_interval(secs => greatest(30, least(coalesce(p_lease_seconds, 960), 3600)));
  v_window timestamptz;
begin
  select * into job from public.generations g where g.id = p_generation for update;
  if not found then return query select 'missing'::text, null::uuid, null::text, null::jsonb; return; end if;
  if job.status not in ('queued', 'processing') then return query select 'finished'::text, null::uuid, null::text, null::jsonb; return; end if;
  if exists (select 1 from public.job_outbox o where o.generation_id = p_generation and o.mode = 'demo') then
    return query select 'blocked'::text, null::uuid, null::text, null::jsonb; return;
  end if;

  if job.status = 'processing' and job.execution_id is not null then
    if job.execution_expires_at > pg_catalog.now() then
      return query select 'active'::text, null::uuid, null::text, null::jsonb; return;
    end if;
    if job.execution_result_path is not null then
      -- A short lease keeps two recoveries from checking the same object at once.
      update public.generations g set execution_expires_at = pg_catalog.now() + interval '2 minutes' where g.id = p_generation;
      return query select 'recover'::text, job.execution_id, job.execution_result_path, job.execution_output; return;
    end if;
    if job.execution_stage is distinct from 'claimed' then
      return query select 'uncertain'::text, job.execution_id, null::text, null::jsonb; return;
    end if;
    if p_recover_only then
      select o.delivery_expires_at into v_window from public.job_outbox o
        where o.generation_id = p_generation and o.mode is not null and o.delivery_expires_at > pg_catalog.now();
      update public.generations g set status = 'queued', execution_id = null, execution_stage = null,
          execution_expires_at = v_window, updated_at = pg_catalog.now() where g.id = p_generation;
      return query select 'released'::text, null::uuid, null::text, null::jsonb; return;
    end if;
  elsif job.status = 'processing' then
    if not p_adopt_legacy or p_recover_only then
      return query select 'active'::text, null::uuid, null::text, null::jsonb; return;
    end if;
  elsif p_recover_only then
    return query select 'queued'::text, null::uuid, null::text, null::jsonb; return;
  end if;

  update public.generations g set status = 'processing', execution_id = v_new, execution_expires_at = v_until,
      execution_stage = 'claimed', attempts = g.attempts + 1, updated_at = pg_catalog.now()
    where g.id = p_generation;
  return query select 'claimed'::text, v_new, null::text, null::jsonb;
end $$;
revoke all on function public.claim_generation_execution(uuid,integer,boolean,boolean) from public, anon, authenticated;
grant execute on function public.claim_generation_execution(uuid,integer,boolean,boolean) to service_role;

-- Committed immediately before the paid request. False means this execution no longer owns
-- the job and must not send anything.
create function public.begin_generation_submission(
  p_generation uuid, p_execution uuid, p_lease_seconds integer default 960
) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update public.generations g set execution_stage = 'submitted', updated_at = pg_catalog.now(),
      execution_expires_at = pg_catalog.now() + pg_catalog.make_interval(secs => greatest(30, least(coalesce(p_lease_seconds, 960), 3600)))
    where g.id = p_generation and g.status = 'processing' and g.execution_id = p_execution and g.execution_stage = 'claimed';
  return found;
end $$;
revoke all on function public.begin_generation_submission(uuid,uuid,integer) from public, anon, authenticated;
grant execute on function public.begin_generation_submission(uuid,uuid,integer) to service_role;

-- An execution that failed before any paid request hands the job back for the queue's retry.
create function public.release_generation_execution(p_generation uuid, p_execution uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_window timestamptz;
begin
  perform 1 from public.generations g where g.id = p_generation for update;
  select o.delivery_expires_at into v_window from public.job_outbox o
    where o.generation_id = p_generation and o.mode is not null and o.delivery_expires_at > pg_catalog.now();
  update public.generations g set status = 'queued', execution_id = null, execution_stage = null,
      execution_expires_at = v_window, updated_at = pg_catalog.now()
    where g.id = p_generation and g.status = 'processing' and g.execution_id = p_execution and g.execution_stage = 'claimed';
  return found;
end $$;
revoke all on function public.release_generation_execution(uuid,uuid) from public, anon, authenticated;
grant execute on function public.release_generation_execution(uuid,uuid) to service_role;

-- Reserved before the upload so a stored result is always tied to its execution. From here the
-- job cannot be failed or reaped (0022) until the result is completed or the reservation released.
create function public.reserve_generation_result(
  p_generation uuid, p_execution uuid, p_path text, p_output jsonb, p_lease_seconds integer default 300
) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(p_path, '') = '' then raise exception 'INVALID_RESULT_PATH'; end if;
  update public.generations g set execution_result_path = p_path, execution_output = p_output, execution_stage = 'reserved',
      execution_expires_at = pg_catalog.now() + pg_catalog.make_interval(secs => greatest(30, least(coalesce(p_lease_seconds, 300), 3600)))
    where g.id = p_generation and g.status = 'processing' and g.execution_id = p_execution
      and g.execution_stage = 'submitted' and g.execution_result_path is null and g.result_path is null;
  return found;
end $$;
revoke all on function public.reserve_generation_result(uuid,uuid,text,jsonb,integer) from public, anon, authenticated;
grant execute on function public.reserve_generation_result(uuid,uuid,text,jsonb,integer) to service_role;

-- stored: the upload is confirmed and completion may be retried without a new request.
-- done: recovery already completed the job with this path. stale: the object belongs to no job.
create function public.confirm_generation_result(
  p_generation uuid, p_execution uuid, p_path text, p_lease_seconds integer default 60
) returns text language plpgsql security definer set search_path = '' as $$
declare job public.generations%rowtype;
begin
  select * into job from public.generations g where g.id = p_generation for update;
  if not found then return 'stale'; end if;
  if job.status = 'done' and job.result_path = p_path then return 'done'; end if;
  if job.status <> 'processing' or job.execution_id is distinct from p_execution
    or job.execution_result_path is distinct from p_path then return 'stale'; end if;
  update public.generations g set execution_stage = 'stored',
      execution_expires_at = pg_catalog.now() + pg_catalog.make_interval(secs => greatest(0, least(coalesce(p_lease_seconds, 60), 3600)))
    where g.id = p_generation;
  return 'stored';
end $$;
revoke all on function public.confirm_generation_result(uuid,uuid,text,integer) from public, anon, authenticated;
grant execute on function public.confirm_generation_result(uuid,uuid,text,integer) to service_role;

-- Only after the storage failure is confirmed (upload refused, or the object is missing or
-- different at recovery). The job becomes failable again through 0022 with the same execution.
create function public.release_generation_result(p_generation uuid, p_execution uuid, p_path text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update public.generations g set execution_result_path = null, execution_output = null, execution_stage = 'submitted',
      execution_expires_at = pg_catalog.now()
    where g.id = p_generation and g.status = 'processing' and g.execution_id = p_execution
      and g.execution_result_path = p_path and g.result_path is null;
  return found;
end $$;
revoke all on function public.release_generation_result(uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.release_generation_result(uuid,uuid,text) to service_role;

-- Executions whose lease ended. The periodic publisher passes each id to
-- claim_generation_execution(p_recover_only => true).
create function public.generation_recovery_candidates() returns table(id uuid)
language sql stable security definer set search_path = '' as $$
  select g.id from public.generations g
  where g.status = 'processing' and g.execution_id is not null and g.execution_expires_at <= pg_catalog.now()
  order by g.execution_expires_at, g.id limit 20
$$;
revoke all on function public.generation_recovery_candidates() from public, anon, authenticated;
grant execute on function public.generation_recovery_candidates() to service_role;

-- A failure callback only ends the delivery window, so the publisher and the reaper look at
-- the job again. It never fails or refunds. unknown ids are kept for reconciliation.
create function public.record_generation_delivery_failure(p_message_id text, p_dlq_id text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare v_outbox uuid; v_generation uuid; v_new boolean;
begin
  if coalesce(p_message_id, '') = '' or pg_catalog.char_length(p_message_id) > 200 then raise exception 'INVALID_MESSAGE_ID'; end if;
  select o.id, o.generation_id into v_outbox, v_generation from public.job_outbox o
    where o.message_id = p_message_id order by o.created_at limit 1 for update;
  insert into public.job_delivery_failures (message_id, outbox_id, dlq_id)
    values (p_message_id, v_outbox, pg_catalog.left(nullif(p_dlq_id, ''), 200))
    on conflict (message_id) do update set seen_count = public.job_delivery_failures.seen_count + 1, last_seen_at = pg_catalog.now()
    returning (xmax = 0) into v_new;
  if not v_new then return 'duplicate'; end if;
  if v_outbox is null then return 'unknown'; end if;
  update public.job_outbox o set delivery_expires_at = pg_catalog.now(), last_error = 'delivery_failed'
    where o.id = v_outbox and o.status = 'sent';
  update public.generations g set execution_expires_at = pg_catalog.now()
    where g.id = v_generation and g.status = 'queued' and g.execution_id is null;
  return 'matched';
end $$;
revoke all on function public.record_generation_delivery_failure(text,text) from public, anon, authenticated;
grant execute on function public.record_generation_delivery_failure(text,text) to service_role;

-- Read-only counts for the publisher's health check and for reconciliation.
create function public.generation_delivery_audit() returns jsonb
language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'unpublished', (select count(*) from public.job_outbox o join public.generations g on g.id = o.generation_id
      where o.mode in ('standard', 'quality_retry') and o.status = 'pending' and g.status = 'queued'),
    'oldest_unpublished_seconds', (select coalesce(extract(epoch from pg_catalog.now() - min(o.created_at))::integer, 0)
      from public.job_outbox o join public.generations g on g.id = o.generation_id
      where o.mode in ('standard', 'quality_retry') and o.status = 'pending' and g.status = 'queued'),
    'last_published_at', (select max(o.sent_at) from public.job_outbox o where o.mode in ('standard', 'quality_retry')),
    'publish_exhausted', (select count(*) from public.job_outbox o where o.mode is not null and o.status = 'failed'),
    'uncertain', (select count(*) from public.generations g where g.status = 'processing' and g.execution_stage = 'submitted'
      and g.execution_result_path is null and g.execution_expires_at <= pg_catalog.now()),
    'stored_not_done', (select count(*) from public.generations g where g.status = 'processing' and g.execution_result_path is not null
      and g.execution_expires_at <= pg_catalog.now()),
    'legacy_pending', (select count(*) from public.job_outbox o where o.mode is null and o.status = 'pending'),
    'delivery_failures', (select count(*) from public.job_delivery_failures),
    'unknown_delivery_failures', (select count(*) from public.job_delivery_failures f where f.outbox_id is null)
  )
$$;
revoke all on function public.generation_delivery_audit() from public, anon, authenticated;
grant execute on function public.generation_delivery_audit() to service_role;

commit;
