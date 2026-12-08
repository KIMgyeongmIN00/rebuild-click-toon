-- Run after 0021. All fixtures roll back. Prints VERIFY_OK. Does not depend on existing data.
-- A function that changes data and a query that reads its effect are separate statements: a query
-- in the same expression as the call keeps the old snapshot (learned with 0019).
-- Test generations start 'failed' and are updated, because of generations_one_active_owner_uidx.
begin;

do $$
declare
  member uuid := gen_random_uuid();
  stranger uuid := gen_random_uuid();
  leaver uuid := gen_random_uuid();
  member_character uuid := gen_random_uuid();
  pose_done uuid := gen_random_uuid();
  legacy_done uuid := gen_random_uuid();
  unknown_done uuid := gen_random_uuid();
  concept_done uuid := gen_random_uuid();
  demo_done uuid := gen_random_uuid();
  pose_running uuid := gen_random_uuid();
  legacy_trace uuid := gen_random_uuid();
  photo uuid;
  leaver_photo uuid;
  answer text;
  recorded boolean;
  stored record;
  summary record;
  fns text[] := array[
    'public.record_generation_rag(uuid,boolean,text,integer,boolean)',
    'public.get_generation_feedback(uuid,uuid)',
    'public.set_generation_feedback(uuid,uuid,text)',
    'public.create_photo_pose_feedback(uuid,boolean,text,integer)',
    'public.set_photo_pose_feedback(uuid,uuid,text)',
    'public.result_feedback_summary(timestamptz,timestamptz)'
  ];
  fn text;
begin
  -- Privileges: service-role functions only; members and visitors reach nothing directly.
  foreach fn in array fns loop
    if has_function_privilege('anon', fn, 'execute') or has_function_privilege('authenticated', fn, 'execute')
      or not has_function_privilege('service_role', fn, 'execute') then
      raise exception 'result feedback function privileges incorrect: %', fn;
    end if;
  end loop;
  if has_function_privilege('service_role', 'public.feedback_generation_owner(uuid,uuid)', 'execute')
    or has_function_privilege('authenticated', 'public.feedback_generation_owner(uuid,uuid)', 'execute')
    or has_table_privilege('anon', 'public.result_feedback', 'select, insert, update, delete')
    or has_table_privilege('authenticated', 'public.result_feedback', 'select, insert, update, delete')
    or has_table_privilege('service_role', 'public.result_feedback', 'insert, update, delete, truncate')
    or not has_table_privilege('service_role', 'public.result_feedback', 'select')
    or not (select relrowsecurity from pg_class where oid = 'public.result_feedback'::regclass) then
    raise exception 'result feedback table privileges or RLS incorrect';
  end if;

  insert into auth.users(id) values (member), (stranger), (leaver);
  insert into public.characters(id, owner, name, ref_path) values (member_character, member, 'feedback fixture', 'verify/feedback-ref.png');
  insert into public.generations(id, owner, character_id, provider, status, kind, model, pose, result_path, visibility) values
    (pose_done, member, member_character, 'openai', 'failed', 'pose', null, '{}', null, 'private'),
    (legacy_done, member, member_character, 'openai', 'failed', 'pose', null, '{}', null, 'private'),
    (unknown_done, member, member_character, 'openai', 'failed', 'pose', null, '{}', null, 'private'),
    (concept_done, member, member_character, 'openai', 'failed', 'concept', null, '{}', null, 'private'),
    (demo_done, member, member_character, 'openai', 'failed', 'pose', null, '{}', null, 'private'),
    (pose_running, member, member_character, 'openai', 'failed', 'pose', null, '{}', null, 'private');
  update public.generations set status = 'done', result_path = 'verify/feedback-a.png', model = 'gpt-image-2' where id = pose_done;
  update public.generations set status = 'done', result_path = 'verify/feedback-b.png', model = 'gpt-image-2' where id = legacy_done;
  update public.generations set status = 'done', result_path = 'verify/feedback-c.png', model = 'gpt-image-2' where id = unknown_done;
  update public.generations set status = 'done', result_path = 'verify/feedback-d.png', model = 'gpt-image-2' where id = concept_done;
  update public.generations set status = 'done', result_path = 'verify/feedback-e.png', model = 'demo' where id = demo_done;
  update public.generations set status = 'processing' where id = pose_running;

  -- The worker's record: only done, pose, non-demo results.
  recorded := public.record_generation_rag(pose_done, true, 'adopted', 2, false);
  if not recorded then raise exception 'pose generation not recorded'; end if;
  if public.record_generation_rag(concept_done, true, 'inactive', 0, false)
    or public.record_generation_rag(demo_done, false, 'off', 0, false)
    or public.record_generation_rag(pose_running, true, 'adopted', 1, true) then
    raise exception 'concept, demo or unfinished generation recorded';
  end if;
  select * into stored from public.result_feedback where generation_id = pose_done;
  if stored.owner <> member or stored.target <> 'generation' or stored.rag_source <> 'run' or stored.rag_enabled is not true
    or stored.rag_used is not true or stored.analysis_examples <> 2 or stored.reference_image or stored.rating is not null then
    raise exception 'worker record wrong: %', to_jsonb(stored);
  end if;
  if exists (select 1 from public.result_feedback where generation_id in (concept_done, demo_done, pose_running)) then
    raise exception 'ineligible rows stored';
  end if;
  begin
    perform public.record_generation_rag(pose_done, true, 'adopted', 33, false);
    raise exception 'out of range example count accepted';
  exception when raise_exception then
    if sqlerrm <> 'INVALID_RAG_RECORD' then raise; end if;
  end;

  -- Reading: someone else's is not found; concept, demo, unfinished are not eligible.
  if public.get_generation_feedback(stranger, pose_done) <> 'not_found'
    or public.get_generation_feedback(member, gen_random_uuid()) <> 'not_found'
    or public.get_generation_feedback(member, concept_done) <> 'not_eligible'
    or public.get_generation_feedback(member, demo_done) <> 'not_eligible'
    or public.get_generation_feedback(member, pose_running) <> 'not_eligible'
    or public.get_generation_feedback(member, pose_done) <> 'none' then
    raise exception 'generation feedback read wrong';
  end if;

  -- Someone else's rating changes nothing.
  answer := public.set_generation_feedback(stranger, pose_done, 'good');
  if answer <> 'not_found' then raise exception 'stranger rated: %', answer; end if;
  if (select rating from public.result_feedback where generation_id = pose_done) is not null then
    raise exception 'stranger rating stored';
  end if;
  answer := public.set_generation_feedback(member, concept_done, 'good');
  if answer <> 'not_eligible' or exists (select 1 from public.result_feedback where generation_id = concept_done) then
    raise exception 'concept rated';
  end if;

  -- Rate, change, cancel.
  answer := public.set_generation_feedback(member, pose_done, 'good');
  if answer <> 'good' then raise exception 'rate answer %', answer; end if;
  select * into stored from public.result_feedback where generation_id = pose_done;
  if stored.rating <> 'good' or stored.rated_at is null then raise exception 'rating not stored'; end if;
  answer := public.set_generation_feedback(member, pose_done, 'bad');
  if answer <> 'bad' or public.get_generation_feedback(member, pose_done) <> 'bad' then raise exception 'rating not changed'; end if;
  answer := public.set_generation_feedback(member, pose_done, null);
  select * into stored from public.result_feedback where generation_id = pose_done;
  if answer <> 'none' or stored.rating is not null or stored.rated_at is not null then raise exception 'rating not cancelled'; end if;
  begin
    perform public.set_generation_feedback(member, pose_done, 'meh');
    raise exception 'invalid rating accepted';
  exception when raise_exception then
    if sqlerrm <> 'INVALID_RATING' then raise; end if;
  end;

  -- A second worker record never overwrites a 'run' row nor its rating.
  answer := public.set_generation_feedback(member, pose_done, 'good');
  recorded := public.record_generation_rag(pose_done, false, 'off', 0, false);
  select * into stored from public.result_feedback where generation_id = pose_done;
  if stored.rag_used is not true or stored.analysis_examples <> 2 or stored.rating <> 'good' then
    raise exception 'run record overwritten: %', to_jsonb(stored);
  end if;

  -- Without a worker record: the last successful image call of the generation decides.
  insert into public.ai_call_events(id, trace_id, generation_id, operation, provider, model, status, duration_ms, input_meta, error_code) values
    (gen_random_uuid(), legacy_trace, legacy_done, 'scene_analysis', 'openai', 'verify-model', 'ok', 1, '{"example_count": 2}', null),
    (gen_random_uuid(), legacy_trace, legacy_done, 'image_generation', 'openai', 'verify-model', 'ok', 1,
      '{"images": [{"bytes": 1, "role": "pose_render"}, {"bytes": 1, "role": "rag_reference"}]}', null),
    (gen_random_uuid(), gen_random_uuid(), legacy_done, 'image_generation', 'openai', 'verify-model', 'error', 1, '{}', 'verify_error');
  update public.ai_call_events set occurred_at = now() - interval '1 minute' where trace_id = legacy_trace;
  answer := public.set_generation_feedback(member, legacy_done, 'bad');
  select * into stored from public.result_feedback where generation_id = legacy_done;
  if answer <> 'bad' or stored.rag_source <> 'call_log' or stored.rag_enabled is not null or stored.rag_used is not true
    or stored.analysis_examples <> 2 or stored.reference_image is not true or stored.rating <> 'bad' then
    raise exception 'call log fallback wrong: %', to_jsonb(stored);
  end if;
  -- A later worker record replaces the fallback and keeps the rating.
  recorded := public.record_generation_rag(legacy_done, true, 'below_threshold', 0, false);
  select * into stored from public.result_feedback where generation_id = legacy_done;
  if stored.rag_source <> 'run' or stored.rag_used or stored.rating <> 'bad' then
    raise exception 'fallback not replaced: %', to_jsonb(stored);
  end if;

  -- Nothing known.
  answer := public.set_generation_feedback(member, unknown_done, 'good');
  select * into stored from public.result_feedback where generation_id = unknown_done;
  if stored.rag_source <> 'none' or stored.rag_used is not null or stored.rating <> 'good' then
    raise exception 'unknown generation wrong: %', to_jsonb(stored);
  end if;

  -- Photo pose analyses.
  photo := public.create_photo_pose_feedback(member, true, 'adopted', 3);
  select * into stored from public.result_feedback where id = photo;
  if stored.owner <> member or stored.target <> 'photo_pose' or stored.generation_id is not null or stored.rag_used is not true
    or stored.pose_examples <> 3 or stored.rating is not null then
    raise exception 'photo record wrong: %', to_jsonb(stored);
  end if;
  answer := public.set_photo_pose_feedback(stranger, photo, 'bad');
  if answer <> 'not_found' or (select rating from public.result_feedback where id = photo) is not null then
    raise exception 'stranger rated a photo analysis';
  end if;
  answer := public.set_photo_pose_feedback(member, gen_random_uuid(), 'bad');
  if answer <> 'not_found' then raise exception 'unknown photo id rated'; end if;
  -- A generation row id is not a photo analysis id.
  answer := public.set_photo_pose_feedback(member, (select id from public.result_feedback where generation_id = pose_done), 'bad');
  if answer <> 'not_found' then raise exception 'generation row rated as photo'; end if;
  answer := public.set_photo_pose_feedback(member, photo, 'good');
  if answer <> 'good' or (select rating from public.result_feedback where id = photo) <> 'good' then raise exception 'photo rating'; end if;
  answer := public.set_photo_pose_feedback(member, photo, null);
  if answer <> 'none' or (select rated_at from public.result_feedback where id = photo) is not null then raise exception 'photo cancel'; end if;
  begin
    perform public.create_photo_pose_feedback(member, true, 'adopted', -1);
    raise exception 'negative example count accepted';
  exception when raise_exception then
    if sqlerrm <> 'INVALID_RAG_RECORD' then raise; end if;
  end;
  answer := public.set_photo_pose_feedback(member, photo, 'bad');
  perform public.create_photo_pose_feedback(member, false, null, 0);

  -- Admin summary over the fixtures only (moved to a window no real row has).
  update public.result_feedback set created_at = '2100-01-01 01:00:00+00' where owner = member;
  for summary in select * from public.result_feedback_summary('2100-01-01 00:00:00+00', '2100-01-02 00:00:00+00') loop
    if not ((summary.target = 'generation' and summary.rag_group = 'used' and summary.results = 1 and summary.rated = 1 and summary.good = 1 and summary.bad = 0)
      or (summary.target = 'generation' and summary.rag_group = 'not_used' and summary.results = 1 and summary.rated = 1 and summary.good = 0 and summary.bad = 1)
      or (summary.target = 'generation' and summary.rag_group = 'unknown' and summary.results = 1 and summary.rated = 1 and summary.good = 1)
      or (summary.target = 'photo_pose' and summary.rag_group = 'used' and summary.results = 1 and summary.rated = 1 and summary.bad = 1)
      or (summary.target = 'photo_pose' and summary.rag_group = 'off' and summary.results = 1 and summary.rated = 0)) then
      raise exception 'summary row wrong: %', to_jsonb(summary);
    end if;
  end loop;
  if (select count(*) from public.result_feedback_summary('2100-01-01 00:00:00+00', '2100-01-02 00:00:00+00')) <> 5 then
    raise exception 'summary row count wrong';
  end if;

  -- Deleting the result or the account deletes the feedback.
  delete from public.generations where id = pose_done;
  if exists (select 1 from public.result_feedback where generation_id = pose_done) then raise exception 'generation delete kept feedback'; end if;
  leaver_photo := public.create_photo_pose_feedback(leaver, true, 'no_query', 0);
  delete from auth.users where id = leaver;
  if exists (select 1 from public.result_feedback where id = leaver_photo) then raise exception 'account delete kept feedback'; end if;

  raise notice 'VERIFY_OK';
end $$;

rollback;
