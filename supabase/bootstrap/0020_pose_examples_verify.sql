-- Run after 0020. All fixtures roll back. Prints VERIFY_OK.
-- A function that changes data and a query that reads its effect are separate statements: a query
-- in the same expression as the call keeps the old snapshot (learned with 0019).
begin;

do $$
declare
  member uuid := gen_random_uuid();
  stranger uuid := gen_random_uuid();
  member_character uuid := gen_random_uuid();
  pose_done uuid := gen_random_uuid();
  public_done uuid := gen_random_uuid();
  concept_done uuid := gen_random_uuid();
  demo_done uuid := gen_random_uuid();
  pose_job uuid;
  public_job uuid;
  claim record;
  stored record;
  ok boolean;
  base_claims integer;
  sig_a text := repeat('a', 64);
  sig_b text := repeat('b', 64);
  sig_seed text := repeat('c', 64);
  vec_a text := '[' || array_to_string(array[1::real] || array_fill(0::real, array[1535]), ',') || ']';
  vec_b text := '[' || array_to_string(array[0::real, 1::real] || array_fill(0::real, array[1534]), ',') || ']';
  query_a extensions.vector := (array[1::real] || array_fill(0::real, array[1535]))::extensions.vector;
  pose jsonb := '{"limbs":{},"angles":{}}';
  model text := 'text-embedding-3-small';
  rig text := 'ultimate-bony/v1';
  contract text := 'clicktoon.rig-data-map/v1';
  fns text[] := array[
    'public.claim_pose_example_job(uuid,integer,integer,integer,integer)',
    'public.finish_pose_example_job(uuid,uuid,text,text,integer,integer)',
    'public.store_pose_examples(uuid,uuid,uuid,integer,text,text,text,jsonb)',
    'public.take_pose_example_dispatch(integer,integer,integer)',
    'public.pose_example_job_summary()',
    'public.store_pose_example_seed(text,integer,text,text,text,text,text,jsonb,extensions.vector)',
    'public.disable_pose_example_seeds(text[],integer,text)',
    'public.match_pose_examples(extensions.vector,uuid,text,integer,text,text,integer)'
  ];
  fn text;
begin
  foreach fn in array fns loop
    if has_function_privilege('anon', fn, 'execute') or has_function_privilege('authenticated', fn, 'execute')
      or not has_function_privilege('service_role', fn, 'execute') then
      raise exception 'pose example function privileges incorrect: %', fn;
    end if;
  end loop;
  if has_function_privilege('anon', 'public.record_pose_example_job()', 'execute')
    or has_function_privilege('authenticated', 'public.record_pose_example_job()', 'execute')
    or has_table_privilege('anon', 'public.pose_examples', 'select')
    or has_table_privilege('authenticated', 'public.pose_examples', 'select')
    or has_table_privilege('authenticated', 'public.pose_example_jobs', 'select')
    or has_table_privilege('service_role', 'public.pose_examples', 'insert, update, delete')
    or has_table_privilege('service_role', 'public.pose_example_jobs', 'insert, update, delete')
    or has_table_privilege('service_role', 'public.pose_example_daily_usage', 'insert, update, delete')
    or not has_table_privilege('service_role', 'public.pose_examples', 'select')
    or not (select relrowsecurity from pg_class where oid = 'public.pose_examples'::regclass)
    or not (select relrowsecurity from pg_class where oid = 'public.pose_example_jobs'::regclass)
    or not (select relrowsecurity from pg_class where oid = 'public.pose_example_daily_usage'::regclass) then
    raise exception 'pose example table privileges or RLS incorrect';
  end if;

  -- Real jobs must not count against the caps inside this transaction.
  update public.pose_example_jobs set lease_expires_at = now() - interval '1 second' where status = 'processing';
  update public.pose_example_jobs set published_at = now() where status in ('pending', 'processing');
  select coalesce(max(claims), 0) into base_claims from public.pose_example_daily_usage
  where day = (now() at time zone 'Asia/Seoul')::date;

  insert into auth.users(id) values (member), (stranger);
  insert into public.characters(id, owner, name, ref_path) values (member_character, member, 'pose fixture', 'verify/pose-ref.png');
  insert into public.generations(id, owner, character_id, provider, status, kind, model, pose, result_path, visibility) values
    (pose_done, member, member_character, 'openai', 'processing', 'pose', null, '{}', null, 'private'),
    (public_done, member, member_character, 'openai', 'processing', 'pose', null, '{}', null, 'private'),
    (concept_done, member, member_character, 'openai', 'failed', 'concept', null, '{}', null, 'private'),
    (demo_done, member, member_character, 'openai', 'failed', 'pose', null, '{}', null, 'private');

  -- Outbox: the done transition records one pose example job next to the image job.
  update public.generations set status = 'done', result_path = 'verify/pose-a.png', model = 'gpt-image-2' where id = pose_done;
  update public.generations set status = 'done', result_path = 'verify/pose-b.png', model = 'gpt-image-2' where id = public_done;
  update public.generations set status = 'done', result_path = 'verify/concept.png', model = 'gpt-image-2' where id = concept_done;
  update public.generations set status = 'done', result_path = 'verify/demo.png', model = 'demo' where id = demo_done;
  update public.generations set status = 'done', updated_at = now() where id = pose_done;
  if (select count(*) from public.pose_example_jobs where generation_id = pose_done) <> 1
    or (select count(*) from public.pose_example_jobs where generation_id = public_done) <> 1
    or exists (select 1 from public.pose_example_jobs where generation_id in (concept_done, demo_done))
    or (select status from public.pose_example_jobs where generation_id = pose_done) <> 'pending'
  then raise exception 'pose example outbox recorded the wrong jobs'; end if;
  if to_regclass('public.visual_index_jobs') is not null
    and (select count(*) from public.visual_index_jobs where generation_id = pose_done) <> 1
  then raise exception 'the image index job is no longer recorded beside the pose job'; end if;
  select id into pose_job from public.pose_example_jobs where generation_id = pose_done;
  select id into public_job from public.pose_example_jobs where generation_id = public_done;

  -- Dispatch and claim caps.
  if (select count(*) from public.take_pose_example_dispatch(1, base_claims + 10, 600)) <> 1
    or (select count(*) from public.take_pose_example_dispatch(2, base_claims + 10, 600)) <> 1
    or exists (select 1 from public.take_pose_example_dispatch(2, base_claims + 10, 600))
  then raise exception 'pose dispatch selected the wrong number of jobs'; end if;
  select * into claim from public.claim_pose_example_job(pose_job, 300, 3, base_claims + 1, 1);
  if claim.claim_outcome <> 'claimed' or claim.claim_generation <> pose_done or claim.claim_attempt <> 1
  then raise exception 'first pose claim failed'; end if;
  if (select claim_outcome from public.claim_pose_example_job(pose_job, 300, 3, base_claims + 10, 2)) <> 'busy'
  then raise exception 'duplicate delivery claimed a leased pose job'; end if;
  if (select claim_outcome from public.claim_pose_example_job(public_job, 300, 3, base_claims + 10, 1)) <> 'concurrency'
  then raise exception 'pose concurrency cap not enforced'; end if;
  if (select claim_outcome from public.claim_pose_example_job(public_job, 300, 3, base_claims + 1, 2)) <> 'daily_cap'
  then raise exception 'pose daily cap not enforced'; end if;

  -- Retry releases the job; a retry at the attempt cap fails it.
  ok := public.finish_pose_example_job(pose_job, gen_random_uuid(), 'retry', 'embedding_error', 0, 3);
  if ok then raise exception 'a foreign lease finished the pose job'; end if;
  ok := public.finish_pose_example_job(pose_job, claim.claim_lease, 'retry', 'embedding_error', 0, 3);
  if not ok then raise exception 'pose retry was rejected'; end if;
  if (select status from public.pose_example_jobs where id = pose_job) <> 'pending'
  then raise exception 'pose retry did not release the job'; end if;

  -- A seed with signature c, then the member's figures: a (new), c (duplicate of the seed), a again.
  perform public.store_pose_example_seed('preset:verify_seed', 1, rig, contract, model, 'seed summary', sig_seed, pose, query_a);
  select * into claim from public.claim_pose_example_job(pose_job, 300, 3, base_claims + 10, 1);
  select * into stored from public.store_pose_examples(gen_random_uuid(), claim.claim_lease, member, 1, rig, contract, model, '[]');
  if stored.store_outcome <> 'lease_lost' then raise exception 'a foreign job stored pose examples'; end if;
  select * into stored from public.store_pose_examples(pose_job, claim.claim_lease, member, 1, rig, contract, model,
    jsonb_build_array(
      jsonb_build_object('figure_index', 0, 'summary', 'a', 'signature', sig_a, 'pose', pose, 'embedding', vec_a),
      jsonb_build_object('figure_index', 1, 'summary', 'c', 'signature', sig_seed, 'pose', pose, 'embedding', vec_b),
      jsonb_build_object('figure_index', 2, 'summary', 'a', 'signature', sig_a, 'pose', pose, 'embedding', vec_a)));
  if stored.store_outcome <> 'stored' or stored.stored <> 1 or stored.duplicates <> 2
  then raise exception 'pose store did not drop near-duplicates (%)', row_to_json(stored); end if;
  if (select status from public.pose_example_jobs where id = pose_job) <> 'done'
    or (select count(*) from public.pose_examples where generation_id = pose_done) <> 1
  then raise exception 'pose store did not finish the job'; end if;
  if (select claim_outcome from public.claim_pose_example_job(pose_job, 300, 3, base_claims + 10, 2)) <> 'finished'
  then raise exception 'a finished pose job was claimed again'; end if;

  -- Search scope: the private example reaches its owner only; the seed reaches everyone.
  if (select count(*) from public.match_pose_examples(query_a, member, model, 1, rig, contract, 20) m where m.source_kind = 'result') <> 1
    or exists (select 1 from public.match_pose_examples(query_a, stranger, model, 1, rig, contract, 20) m where m.source_kind = 'result')
    or exists (select 1 from public.match_pose_examples(query_a, null, model, 1, rig, contract, 20) m where m.source_kind = 'result')
    or (select count(*) from public.match_pose_examples(query_a, stranger, model, 1, rig, contract, 20) m where m.seed_key = 'preset:verify_seed') <> 1
    or (select corpus from public.match_pose_examples(query_a, member, model, 1, rig, contract, 20) m where m.source_kind = 'result') <> 'owner'
  then raise exception 'pose search scope incorrect for a private work'; end if;
  if exists (select 1 from public.match_pose_examples(query_a, member, model, 2, rig, contract, 20))
    or exists (select 1 from public.match_pose_examples(query_a, member, model, 1, 'skinned-v3', contract, 20))
    or exists (select 1 from public.match_pose_examples(query_a, member, 'other-model', 1, rig, contract, 20))
  then raise exception 'pose search mixed versions, rigs or models'; end if;

  -- Making the work public shares it; making it private again withdraws it at once.
  update public.generations set visibility = 'composition' where id = pose_done;
  if (select corpus from public.match_pose_examples(query_a, stranger, model, 1, rig, contract, 20) m where m.source_kind = 'result') <> 'shared'
  then raise exception 'a public work was not shared'; end if;
  update public.generations set visibility = 'private' where id = pose_done;
  if exists (select 1 from public.match_pose_examples(query_a, stranger, model, 1, rig, contract, 20) m where m.source_kind = 'result')
  then raise exception 'an unpublished work stayed shared'; end if;

  -- A store after the work stopped being a finished pose work is stale.
  select * into claim from public.claim_pose_example_job(public_job, 300, 3, base_claims + 10, 1);
  update public.generations set status = 'failed' where id = public_done;
  select * into stored from public.store_pose_examples(public_job, claim.claim_lease, member, 1, rig, contract, model,
    jsonb_build_array(jsonb_build_object('figure_index', 0, 'summary', 'b', 'signature', sig_b, 'pose', pose, 'embedding', vec_b)));
  if stored.store_outcome <> 'stale' then raise exception 'a stale work stored pose examples'; end if;
  if (select status || ':' || last_error from public.pose_example_jobs where id = public_job) <> 'skipped:source_changed'
    or exists (select 1 from public.pose_examples where generation_id = public_done)
  then raise exception 'a stale pose job was not skipped'; end if;

  -- Disabled seeds leave the search; deleting the work deletes its examples and job.
  perform public.disable_pose_example_seeds(array['preset:other'], 1, model);
  if exists (select 1 from public.match_pose_examples(query_a, stranger, model, 1, rig, contract, 20) m where m.seed_key = 'preset:verify_seed')
  then raise exception 'a disabled seed is still searched'; end if;
  delete from public.generations where id = pose_done;
  if exists (select 1 from public.pose_examples where generation_id = pose_done)
    or exists (select 1 from public.pose_example_jobs where generation_id = pose_done)
  then raise exception 'a deleted work kept its pose examples'; end if;

  begin
    perform public.claim_pose_example_job(public_job, 1, 3, 10, 1);
    raise exception 'invalid pose lease length accepted';
  exception when invalid_parameter_value then null;
  end;

  raise notice 'VERIFY_OK';
end $$;

rollback;
