-- Run after 0035. All fixtures roll back. Prints VERIFY_OK. Does not depend on existing data.
begin;

do $$
declare
  member uuid := gen_random_uuid(); hero uuid := gen_random_uuid(); made uuid; i integer; fn text; before jsonb; summary jsonb;
begin
  foreach fn in array array['public.offer_service_survey(uuid)', 'public.close_service_survey(uuid)',
    'public.submit_service_survey(uuid,text,integer,text[],text,text,text)', 'public.service_survey_summary(timestamptz,timestamptz)'] loop
    if has_function_privilege('anon', fn, 'execute') or has_function_privilege('authenticated', fn, 'execute')
      or not has_function_privilege('service_role', fn, 'execute') then raise exception 'privileges incorrect: %', fn; end if;
  end loop;
  if has_table_privilege('authenticated', 'public.service_surveys', 'select, insert, update, delete')
    or not (select bool_and(relrowsecurity) from pg_class where oid in ('public.service_surveys'::regclass, 'public.service_survey_prompts'::regclass)) then raise exception 'table privileges incorrect'; end if;

  before := public.service_survey_summary(now() - interval '1 hour', now() + interval '1 hour');
  insert into auth.users(id) values (member);
  update auth.users set created_at = now() - interval '12 days' where id = member;
  insert into public.characters(id, owner, name, ref_path) values (hero, member, 'survey', 'verify/s.png');
  for i in 1..5 loop
    if public.offer_service_survey(member) then raise exception 'asked before the 5th picture'; end if;
    made := gen_random_uuid();
    insert into public.generations(id, owner, character_id, provider, status, kind, pose, visibility) values (made, member, hero, 'openai', 'failed', 'pose', '{}', 'private');
    update public.generations set status = 'done', result_path = 'verify/' || made || '.png', model = 'm' where id = made;
  end loop;
  if not public.offer_service_survey(member) then raise exception 'not asked after the 5th picture'; end if;
  if public.offer_service_survey(member) then raise exception 'asked twice'; end if;
  perform public.close_service_survey(member); perform public.close_service_survey(member);
  if (select closed from public.service_survey_prompts where user_id = member) <> 1 then raise exception 'one showing closed twice'; end if;
  update public.service_survey_prompts set last_shown_at = now() - interval '8 days', last_closed_at = now() - interval '8 days' where user_id = member;
  if not public.offer_service_survey(member) then raise exception 'not asked again after 7 days'; end if;
  perform public.close_service_survey(member);
  update public.service_survey_prompts set last_shown_at = now() - interval '300 days', last_closed_at = now() - interval '300 days' where user_id = member;
  if public.offer_service_survey(member) then raise exception 'asked after two closes'; end if;

  if not public.submit_service_survey(member, 'menu', 2, array['speed', 'other'], '  ', ' slow ', 'mobile') then raise exception 'answer refused'; end if;
  if not exists (select 1 from public.service_surveys where user_id = member and works_made = 5 and days_since_signup = 12 and other_reason is null and opinion = 'slow') then raise exception 'answer stored incorrectly'; end if;
  if public.offer_service_survey(member) then raise exception 'asked within 90 days of an answer'; end if;
  update public.service_survey_prompts set answered_at = now() - interval '91 days' where user_id = member;
  if not public.offer_service_survey(member) then raise exception 'not asked 90 days after an answer'; end if;
  begin perform public.submit_service_survey(member, 'menu', 2, array['nope'], null, null, 'pc'); raise exception 'unknown reason stored'; exception when check_violation then null; end;
  begin perform public.submit_service_survey(member, 'menu', 6, null, null, null, 'pc'); raise exception 'score 6 stored'; exception when check_violation then null; end;
  for i in 1..4 loop if not public.submit_service_survey(member, 'home', 5, null, null, null, 'pc') then raise exception 'refused too early'; end if; end loop;
  if public.submit_service_survey(member, 'home', 5, null, null, null, 'pc') then raise exception 'sixth answer in a day stored'; end if;

  summary := public.service_survey_summary(now() - interval '1 hour', now() + interval '1 hour');
  if (summary->>'answers')::int - (before->>'answers')::int <> 5 or (summary#>>'{reasons,speed}')::int - coalesce((before#>>'{reasons,speed}')::int, 0) <> 1
    or (summary->>'shown')::int - (before->>'shown')::int <> 3 or summary::text like '%' || member::text || '%' then raise exception 'summary incorrect: %', summary; end if;
  raise notice 'VERIFY_OK';
end $$;
select 'VERIFY_OK' as result;

rollback;
