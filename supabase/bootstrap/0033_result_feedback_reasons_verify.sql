-- Run after 0033. All fixtures roll back. Prints VERIFY_OK. Does not depend on existing data.
begin;

do $$
declare
  member uuid := gen_random_uuid();
  stranger uuid := gen_random_uuid();
  member_character uuid := gen_random_uuid();
  works uuid[] := array[gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid()];
  asked boolean[] := '{}';
  answer jsonb;
  summary jsonb;
  fn text;
  i integer;
begin
  foreach fn in array array[
    'public.get_generation_feedback_detail(uuid,uuid)',
    'public.set_generation_feedback_detail(uuid,uuid,text,text,text)',
    'public.offer_generation_feedback(uuid,uuid,integer)',
    'public.result_feedback_reason_summary(timestamptz,timestamptz)'
  ] loop
    if has_function_privilege('anon', fn, 'execute') or has_function_privilege('authenticated', fn, 'execute')
      or not has_function_privilege('service_role', fn, 'execute') then raise exception 'privileges incorrect: %', fn; end if;
  end loop;

  insert into auth.users(id) values (member), (stranger);
  insert into public.characters(id, owner, name, ref_path) values (member_character, member, 'feedback fixture', 'verify/reason-ref.png');
  -- Six results, one after another; the popup is offered on each as it finishes.
  for i in 1..6 loop
    insert into public.generations(id, owner, character_id, provider, status, kind, pose, visibility, created_at)
    values (works[i], member, member_character, 'openai', 'failed', 'pose', '{}', 'private', now() - make_interval(mins => 60 - i));
    if public.offer_generation_feedback(member, works[i], 3) then raise exception 'offered on a failed result'; end if;
    update public.generations set status = 'done', result_path = 'verify/reason-' || i || '.png', model = 'gpt-image-2' where id = works[i];
    if public.offer_generation_feedback(stranger, works[i], 1) is not null then raise exception 'offered to someone else'; end if;
    asked := asked || public.offer_generation_feedback(member, works[i], 3);
  end loop;
  if asked <> array[false, false, true, false, false, true] then raise exception 'offer rhythm incorrect: %', asked; end if;
  if public.offer_generation_feedback(member, works[6], 1) then raise exception 'offered twice for one result'; end if;
  if public.offer_generation_feedback(member, works[4], 1) then raise exception 'offered for an older result'; end if;

  answer := public.set_generation_feedback_detail(member, works[6], 'bad', null, 'popup');
  if answer <> '{"state":"bad","reason":null}'::jsonb then raise exception 'bad without a reason: %', answer; end if;
  answer := public.set_generation_feedback_detail(member, works[6], 'bad', 'pose', 'popup');
  answer := public.get_generation_feedback_detail(member, works[6]);
  if answer <> '{"state":"bad","reason":"pose"}'::jsonb then raise exception 'reason not stored: %', answer; end if;
  answer := public.set_generation_feedback_detail(member, works[5], 'bad', 'style', 'works');
  answer := public.set_generation_feedback_detail(member, works[5], 'good', null, 'works');
  answer := public.get_generation_feedback_detail(member, works[5]);
  if answer <> '{"state":"good","reason":null}'::jsonb then raise exception 'reason kept after a change: %', answer; end if;
  answer := public.set_generation_feedback_detail(stranger, works[6], 'good', null, 'works');
  if answer ->> 'state' <> 'not_found' then raise exception 'someone else rated: %', answer; end if;
  begin
    perform public.set_generation_feedback_detail(member, works[6], 'good', 'pose', 'popup');
    raise exception 'reason accepted with good';
  exception when others then if sqlerrm <> 'INVALID_REASON' then raise; end if; end;
  begin
    perform public.set_generation_feedback_detail(member, works[6], 'bad', 'pose', 'elsewhere');
    raise exception 'unknown surface accepted';
  exception when others then if sqlerrm <> 'INVALID_SURFACE' then raise; end if; end;

  summary := public.result_feedback_reason_summary(now() - interval '1 minute', now() + interval '1 minute');
  if (summary -> 'reasons' ->> 'pose')::integer < 1 or (summary ->> 'prompted')::integer < 2 or (summary ->> 'answered')::integer < 1
    or (summary -> 'surfaces' ->> 'works')::integer < 1 then raise exception 'summary incorrect: %', summary; end if;
  raise notice 'VERIFY_OK';
end $$;
select 'VERIFY_OK' as result;

rollback;
