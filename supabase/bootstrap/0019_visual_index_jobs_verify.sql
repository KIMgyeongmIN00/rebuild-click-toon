-- Run after 0019. All fixtures and the lease adjustments below roll back. Prints VERIFY_OK.
begin;

do $$
declare
  member uuid := gen_random_uuid();
  member_character uuid := gen_random_uuid();
  pose_done uuid := gen_random_uuid();
  second_done uuid := gen_random_uuid();
  concept_done uuid := gen_random_uuid();
  demo_done uuid := gen_random_uuid();
  pose_job uuid;
  second_job uuid;
  claim record;
  second_claim record;
  outcome text;
  stored record;
  base_claims integer;
  revision text := 'results/' || gen_random_uuid() || '.png';
  vector extensions.vector := (array[1::real] || array_fill(0::real, array[1535]))::extensions.vector;
  fns text[] := array[
    'public.claim_visual_index_job(uuid,integer,integer,integer,integer)',
    'public.finish_visual_index_job(uuid,uuid,text,text,integer,integer)',
    'public.store_visual_index_result(uuid,uuid,text,uuid,text,integer,jsonb,text,extensions.vector)',
    'public.take_visual_index_dispatch(integer,integer,integer)',
    'public.reconcile_visual_result_embeddings(text,integer,integer)',
    'public.visual_index_job_summary()'
  ];
  fn text;
begin
  foreach fn in array fns loop
    if has_function_privilege('anon', fn, 'execute') or has_function_privilege('authenticated', fn, 'execute')
      or not has_function_privilege('service_role', fn, 'execute') then
      raise exception 'visual index function privileges incorrect: %', fn;
    end if;
  end loop;
  if has_function_privilege('anon', 'public.record_visual_index_job()', 'execute')
    or has_function_privilege('authenticated', 'public.record_visual_index_job()', 'execute')
    or has_table_privilege('anon', 'public.visual_index_jobs', 'select')
    or has_table_privilege('authenticated', 'public.visual_index_jobs', 'select')
    or has_table_privilege('authenticated', 'public.visual_index_daily_usage', 'select')
    or has_table_privilege('service_role', 'public.visual_index_jobs', 'insert, update, delete')
    or not has_table_privilege('service_role', 'public.visual_index_jobs', 'select')
    or not (select relrowsecurity from pg_class where oid = 'public.visual_index_jobs'::regclass)
    or not (select relrowsecurity from pg_class where oid = 'public.visual_index_daily_usage'::regclass) then
    raise exception 'visual index table privileges or RLS incorrect';
  end if;

  -- Live leases of real jobs would count against the concurrency cap in this transaction only.
  update public.visual_index_jobs set lease_expires_at = now() - interval '1 second'
  where status = 'processing';
  -- Existing due jobs count as just published, so dispatch below only sees the fixtures.
  update public.visual_index_jobs set published_at = now() where status in ('pending', 'processing');
  select coalesce(max(claims), 0) into base_claims from public.visual_index_daily_usage
  where day = (now() at time zone 'Asia/Seoul')::date;

  insert into auth.users(id) values (member);
  insert into public.characters(id, owner, name, ref_path) values (member_character, member, 'index fixture', 'verify/index-ref.png');
  insert into public.generations(id, owner, character_id, provider, status, kind, model, pose, result_path, visibility) values
    (pose_done, member, member_character, 'openai', 'processing', 'pose', null, '{}', null, 'private'),
    (second_done, member, member_character, 'openai', 'failed', 'pose', null, '{}', null, 'private'),
    (concept_done, member, member_character, 'openai', 'failed', 'concept', null, '{}', null, 'private'),
    (demo_done, member, member_character, 'openai', 'failed', 'pose', null, '{}', null, 'private');

  -- Outbox: the done transition records exactly one job; concept, demo and re-updates do not.
  update public.generations set status = 'done', result_path = 'verify/index-a.png', model = 'gpt-image-2' where id = pose_done;
  update public.generations set status = 'done', result_path = 'verify/index-b.png', model = 'gpt-image-2' where id = second_done;
  update public.generations set status = 'done', result_path = 'verify/concept.png', model = 'gpt-image-2' where id = concept_done;
  update public.generations set status = 'done', result_path = 'verify/demo.png', model = 'demo' where id = demo_done;
  update public.generations set status = 'done', updated_at = now() where id = pose_done;
  if (select count(*) from public.visual_index_jobs where generation_id = pose_done) <> 1
    or (select count(*) from public.visual_index_jobs where generation_id = second_done) <> 1
    or exists (select 1 from public.visual_index_jobs where generation_id in (concept_done, demo_done))
    or (select status from public.visual_index_jobs where generation_id = pose_done) <> 'pending'
  then raise exception 'outbox trigger recorded the wrong jobs'; end if;
  select id into pose_job from public.visual_index_jobs where generation_id = pose_done;
  select id into second_job from public.visual_index_jobs where generation_id = second_done;

  insert into public.image_object_map(source_bucket, source_path, r2_key, content_type, byte_size, sha256, copy_state, verified_at)
  values ('results', 'verify/index-a.png', revision, 'image/png', 10, repeat('a', 64), 'verified', now());

  -- Dispatch: free slots only, and a published job is not published again right away.
  if (select count(*) from public.take_visual_index_dispatch(1, base_claims + 10, 600)) <> 1
    or (select count(*) from public.take_visual_index_dispatch(2, base_claims + 10, 600)) <> 1
    or exists (select 1 from public.take_visual_index_dispatch(2, base_claims + 10, 600))
  then raise exception 'dispatch selected the wrong number of jobs'; end if;

  -- Claim: one lease at a time, the concurrency cap and the daily cap hold.
  select * into claim from public.claim_visual_index_job(pose_job, 300, 3, base_claims + 1, 1);
  if claim.claim_outcome <> 'claimed' or claim.claim_generation <> pose_done or claim.claim_attempt <> 1
  then raise exception 'first claim failed'; end if;
  if (select claim_outcome from public.claim_visual_index_job(pose_job, 300, 3, base_claims + 10, 2)) <> 'busy'
  then raise exception 'duplicate delivery claimed a leased job'; end if;
  if (select claim_outcome from public.claim_visual_index_job(second_job, 300, 3, base_claims + 10, 1)) <> 'concurrency'
  then raise exception 'concurrency cap not enforced'; end if;
  if (select claim_outcome from public.claim_visual_index_job(second_job, 300, 3, base_claims + 1, 2)) <> 'daily_cap'
  then raise exception 'daily cap not enforced'; end if;
  if exists (select 1 from public.take_visual_index_dispatch(2, base_claims + 1, 600))
  then raise exception 'dispatch ignored the daily cap'; end if;

  -- A wrong lease cannot store or finish.
  if public.store_visual_index_result(pose_job, gen_random_uuid(), 'verify/index-a.png', member, revision, 1, '{}', 'text-embedding-3-small', vector) <> 'lease_lost'
    or public.finish_visual_index_job(pose_job, gen_random_uuid(), 'retry', 'model_error', 0, 3)
  then raise exception 'a foreign lease changed the job'; end if;

  -- Retry returns the job to pending; an expired lease can be reclaimed as the next attempt.
  -- A check must be a separate statement: a query in the same expression as the call keeps the old snapshot.
  if not public.finish_visual_index_job(pose_job, claim.claim_lease, 'retry', 'model_error', 0, 3)
  then raise exception 'retry was rejected'; end if;
  if (select status from public.visual_index_jobs where id = pose_job) <> 'pending'
  then raise exception 'retry did not release the job'; end if;
  select * into claim from public.claim_visual_index_job(pose_job, 300, 3, base_claims + 10, 1);
  update public.visual_index_jobs set lease_expires_at = now() - interval '1 second' where id = pose_job;
  select * into second_claim from public.claim_visual_index_job(pose_job, 300, 3, base_claims + 10, 1);
  if claim.claim_outcome <> 'claimed' or second_claim.claim_outcome <> 'claimed' or second_claim.claim_attempt <> 3
  then raise exception 'expired lease was not reclaimable'; end if;
  if public.store_visual_index_result(pose_job, claim.claim_lease, 'verify/index-a.png', member, revision, 1, '{}', 'text-embedding-3-small', vector) <> 'lease_lost'
  then raise exception 'the expired lease holder stored a result'; end if;

  -- Visibility changed before the store: the current (public) visibility is stored.
  update public.generations set visibility = 'composition' where id = pose_done;
  outcome := public.store_visual_index_result(pose_job, second_claim.claim_lease, 'verify/index-a.png', member, revision, 1,
    '{"version":1}', 'text-embedding-3-small', vector);
  select corpus, visibility into stored from public.visual_embeddings
  where source_kind = 'result' and source_id = pose_done and embedding_model = 'text-embedding-3-small';
  if outcome <> 'stored' or stored.corpus <> 'shared' or stored.visibility <> 'public'
    or (select status from public.visual_index_jobs where id = pose_job) <> 'done'
    or (select source_revision from public.visual_index_jobs where id = pose_job) <> revision
  then raise exception 'store did not use the current source visibility'; end if;
  if (select claim_outcome from public.claim_visual_index_job(pose_job, 300, 3, base_claims + 10, 2)) <> 'finished'
  then raise exception 'a finished job was claimed again'; end if;

  -- Visibility removed after indexing: reconcile moves the vector to the owner corpus without reanalysis.
  update public.generations set visibility = 'private' where id = pose_done;
  if public.reconcile_visual_result_embeddings('text-embedding-3-small', 1, 1000) < 1
  then raise exception 'reconcile changed nothing'; end if;
  if (select visibility from public.visual_embeddings where source_kind = 'result' and source_id = pose_done
        and embedding_model = 'text-embedding-3-small') <> 'private'
  then raise exception 'reconcile did not follow the visibility change'; end if;

  -- Replaced file: the second job holds a lease but the revision no longer matches.
  select * into claim from public.claim_visual_index_job(second_job, 300, 3, base_claims + 10, 2);
  if claim.claim_outcome <> 'claimed' then raise exception 'second job was not claimed'; end if;
  outcome := public.store_visual_index_result(second_job, claim.claim_lease, 'verify/index-b.png', member, revision, 1, '{}', 'text-embedding-3-small', vector);
  if outcome <> 'stale'
    or (select status || ':' || last_error from public.visual_index_jobs where id = second_job) <> 'skipped:source_changed'
    or exists (select 1 from public.visual_embeddings where source_id = second_done)
  then raise exception 'a stale source was stored'; end if;

  -- Retry cap turns the job into a permanent failure.
  update public.visual_index_jobs set status = 'pending', attempts = 2, completed_at = null, last_error = null where id = second_job;
  select * into claim from public.claim_visual_index_job(second_job, 300, 3, base_claims + 10, 2);
  if not public.finish_visual_index_job(second_job, claim.claim_lease, 'retry', 'model_error', 0, 3)
  then raise exception 'final retry was rejected'; end if;
  if (select status from public.visual_index_jobs where id = second_job) <> 'failed'
  then raise exception 'retry cap not enforced'; end if;

  begin
    perform public.claim_visual_index_job(pose_job, 1, 3, 10, 1);
    raise exception 'invalid lease length accepted';
  exception when invalid_parameter_value then null;
  end;

  -- Deleting the generation removes its jobs.
  delete from public.generations where id = second_done;
  if exists (select 1 from public.visual_index_jobs where id = second_job)
  then raise exception 'deleted generation kept its index job'; end if;

  raise notice 'VERIFY_OK';
end $$;

rollback;
