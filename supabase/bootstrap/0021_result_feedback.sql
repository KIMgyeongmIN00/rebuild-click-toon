-- Result feedback for RAG accuracy: a member rates a photo pose analysis or a pose generation
-- (마음에 들어요 / 아쉬워요, cancel or change any time), and each rating sits next to whether
-- retrieval actually fed that result. Additive. The app works without it (feedback UI hidden).
--
-- One row per result:
--   generation  completed pose generation (not concept, not demo). The worker records which
--               retrieval reached the image call right after completion ('run'). A result
--               finished before that (or whose record failed) is filled from the AI call ledger
--               when it is first rated ('call_log'), else left unknown ('none').
--   photo_pose  one successful photo analysis. The route creates the row and hands only its id
--               to the browser; the photo, the observation and the pose are not stored.
-- The retrieval fields are written only by these functions, never from a client value.
-- Deleting the result or the account deletes the row (foreign keys cascade).
begin;

create table public.result_feedback (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null references auth.users(id) on delete cascade,
  target text not null check (target in ('generation', 'photo_pose')),
  generation_id uuid unique,
  rag_source text not null check (rag_source in ('run', 'call_log', 'none')),
  -- Was any retrieval switched on for this result; null when not known.
  rag_enabled boolean,
  -- Did retrieved examples or a reference actually go into this result; null when not known.
  rag_used boolean,
  rag_outcome text check (rag_outcome ~ '^[a-z_]{1,32}$'),
  -- generation: pre-analysis examples in the applied analysis, retrieved composition reference.
  analysis_examples smallint check (analysis_examples between 0 and 32),
  reference_image boolean,
  -- photo_pose: retrieved examples put into the estimate prompt.
  pose_examples smallint check (pose_examples between 0 and 32),
  rating text check (rating in ('good', 'bad')),
  rated_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (generation_id, owner) references public.generations(id, owner) on delete cascade,
  check ((target = 'generation') = (generation_id is not null)),
  check (target = 'generation' or (analysis_examples is null and reference_image is null)),
  check (target = 'photo_pose' or pose_examples is null),
  check ((rating is null) = (rated_at is null))
);
create index result_feedback_owner_idx on public.result_feedback(owner);
create index result_feedback_created_idx on public.result_feedback(created_at);

alter table public.result_feedback enable row level security;
revoke all on table public.result_feedback from public, anon, authenticated, service_role;
grant select on table public.result_feedback to service_role;

-- The worker, after a pose generation is done. Idempotent; a 'run' row is never overwritten.
create function public.record_generation_rag(
  p_generation uuid, p_enabled boolean, p_outcome text, p_analysis_examples integer, p_reference_image boolean
) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid;
  v_examples integer := coalesce(p_analysis_examples, 0);
  v_reference boolean := coalesce(p_reference_image, false);
begin
  if v_examples < 0 or v_examples > 32 or (p_outcome is not null and p_outcome !~ '^[a-z_]{1,32}$') then
    raise exception 'INVALID_RAG_RECORD';
  end if;
  select g.owner into v_owner from public.generations g
  where g.id = p_generation and g.status = 'done' and g.kind = 'pose' and g.model is distinct from 'demo';
  if not found then return false; end if;
  insert into public.result_feedback as f
    (owner, target, generation_id, rag_source, rag_enabled, rag_used, rag_outcome, analysis_examples, reference_image)
  values (v_owner, 'generation', p_generation, 'run', coalesce(p_enabled, false), v_examples > 0 or v_reference,
    p_outcome, v_examples, v_reference)
  on conflict (generation_id) do update set
    rag_source = 'run', rag_enabled = excluded.rag_enabled, rag_used = excluded.rag_used,
    rag_outcome = excluded.rag_outcome, analysis_examples = excluded.analysis_examples,
    reference_image = excluded.reference_image
  where f.rag_source <> 'run';
  return true;
end $$;

-- A pose generation that can be rated: mine, done, pose, not demo.
create function public.feedback_generation_owner(p_owner uuid, p_generation uuid)
returns text
language sql stable security definer set search_path = '' as $$
  select case
    when g.id is null then 'not_found'
    when g.status = 'done' and g.kind = 'pose' and g.model is distinct from 'demo' then 'eligible'
    else 'not_eligible'
  end
  from (select 1) one
  left join public.generations g on g.id = p_generation and g.owner = p_owner;
$$;

-- 'not_found' (missing or someone else's), 'not_eligible' (unfinished, concept, demo),
-- otherwise the current rating: 'good', 'bad' or 'none'.
create function public.get_generation_feedback(p_owner uuid, p_generation uuid)
returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  v_state text := public.feedback_generation_owner(p_owner, p_generation);
  v_rating text;
begin
  if v_state <> 'eligible' then return v_state; end if;
  select f.rating into v_rating from public.result_feedback f
  where f.generation_id = p_generation and f.owner = p_owner;
  return coalesce(v_rating, 'none');
end $$;

-- Sets ('good' or 'bad') or cancels (null) the rating of one of my pose generations.
-- Returns as get_generation_feedback does.
create function public.set_generation_feedback(p_owner uuid, p_generation uuid, p_rating text)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_state text;
  v_trace uuid;
  v_reference boolean;
  v_examples integer;
begin
  if p_rating is not null and p_rating not in ('good', 'bad') then raise exception 'INVALID_RATING'; end if;
  v_state := public.feedback_generation_owner(p_owner, p_generation);
  if v_state <> 'eligible' then return v_state; end if;

  if not exists (select 1 from public.result_feedback f where f.generation_id = p_generation) then
    -- No record from the worker: read the last successful image call of this generation.
    select e.trace_id,
      exists (select 1 from jsonb_array_elements(case when jsonb_typeof(e.input_meta -> 'images') = 'array'
        then e.input_meta -> 'images' else '[]'::jsonb end) image where image ->> 'role' = 'rag_reference')
    into v_trace, v_reference
    from public.ai_call_events e
    where e.generation_id = p_generation and e.operation = 'image_generation' and e.status = 'ok'
    order by e.occurred_at desc, e.id desc limit 1;
    if v_trace is not null then
      select coalesce(max(greatest(0, least(32, floor((e.input_meta ->> 'example_count')::numeric)))::integer), 0) into v_examples
      from public.ai_call_events e
      where e.trace_id = v_trace and e.generation_id = p_generation and e.operation = 'scene_analysis'
        and e.status = 'ok' and jsonb_typeof(e.input_meta -> 'example_count') = 'number';
      insert into public.result_feedback (owner, target, generation_id, rag_source, rag_used, analysis_examples, reference_image)
      values (p_owner, 'generation', p_generation, 'call_log', v_examples > 0 or v_reference, v_examples, v_reference)
      on conflict (generation_id) do nothing;
    else
      insert into public.result_feedback (owner, target, generation_id, rag_source)
      values (p_owner, 'generation', p_generation, 'none')
      on conflict (generation_id) do nothing;
    end if;
  end if;

  update public.result_feedback f
  set rating = p_rating, rated_at = case when p_rating is null then null else now() end
  where f.generation_id = p_generation and f.owner = p_owner;
  return coalesce(p_rating, 'none');
end $$;

-- The photo pose route, after a successful analysis. Returns the id handed to the browser.
create function public.create_photo_pose_feedback(p_owner uuid, p_enabled boolean, p_outcome text, p_pose_examples integer)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_examples integer := coalesce(p_pose_examples, 0);
begin
  if v_examples < 0 or v_examples > 32 or (p_outcome is not null and p_outcome !~ '^[a-z_]{1,32}$') then
    raise exception 'INVALID_RAG_RECORD';
  end if;
  insert into public.result_feedback (owner, target, rag_source, rag_enabled, rag_used, rag_outcome, pose_examples)
  values (p_owner, 'photo_pose', 'run', coalesce(p_enabled, false), v_examples > 0, p_outcome, v_examples)
  returning id into v_id;
  return v_id;
end $$;

-- 'not_found' for a missing id or someone else's, otherwise the stored rating or 'none'.
create function public.set_photo_pose_feedback(p_owner uuid, p_id uuid, p_rating text)
returns text
language plpgsql security definer set search_path = '' as $$
begin
  if p_rating is not null and p_rating not in ('good', 'bad') then raise exception 'INVALID_RATING'; end if;
  update public.result_feedback f
  set rating = p_rating, rated_at = case when p_rating is null then null else now() end
  where f.id = p_id and f.owner = p_owner and f.target = 'photo_pose';
  if not found then return 'not_found'; end if;
  return coalesce(p_rating, 'none');
end $$;

-- Admin summary by target and retrieval use, for results created in the period. No member data.
--   used      retrieved examples or a reference went into the result
--   not_used  retrieval was on (or the call log shows none) but nothing was adopted
--   off       every retrieval switch was off
--   unknown   finished before this record existed and the call log has nothing
create function public.result_feedback_summary(p_from timestamptz, p_to timestamptz)
returns table (target text, rag_group text, results bigint, rated bigint, good bigint, bad bigint)
language sql stable security definer set search_path = '' as $$
  select f.target,
    case when f.rag_used then 'used' when f.rag_used is null then 'unknown'
      when f.rag_enabled is false then 'off' else 'not_used' end as rag_group,
    count(*), count(f.rating), count(*) filter (where f.rating = 'good'), count(*) filter (where f.rating = 'bad')
  from public.result_feedback f
  where f.created_at >= p_from and f.created_at < p_to
  group by 1, 2
  order by 1, 2;
$$;

revoke all on function public.record_generation_rag(uuid, boolean, text, integer, boolean) from public, anon, authenticated, service_role;
revoke all on function public.feedback_generation_owner(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function public.get_generation_feedback(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function public.set_generation_feedback(uuid, uuid, text) from public, anon, authenticated, service_role;
revoke all on function public.create_photo_pose_feedback(uuid, boolean, text, integer) from public, anon, authenticated, service_role;
revoke all on function public.set_photo_pose_feedback(uuid, uuid, text) from public, anon, authenticated, service_role;
revoke all on function public.result_feedback_summary(timestamptz, timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.record_generation_rag(uuid, boolean, text, integer, boolean) to service_role;
grant execute on function public.get_generation_feedback(uuid, uuid) to service_role;
grant execute on function public.set_generation_feedback(uuid, uuid, text) to service_role;
grant execute on function public.create_photo_pose_feedback(uuid, boolean, text, integer) to service_role;
grant execute on function public.set_photo_pose_feedback(uuid, uuid, text) to service_role;
grant execute on function public.result_feedback_summary(timestamptz, timestamptz) to service_role;

commit;
