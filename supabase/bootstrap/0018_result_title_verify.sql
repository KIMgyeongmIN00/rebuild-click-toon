-- Run after 0018. Everything is rolled back.
begin;

do $$
declare
  member uuid := 'f1800000-0000-4000-8000-000000000001';
  character uuid := 'f1800000-0000-4000-8000-000000000010';
  work uuid := 'f1800000-0000-4000-8000-000000000011';
  bad text;
begin
  insert into auth.users(id) values (member);
  insert into public.characters(id, owner, name, ref_path) values (character, member, 'verify', 'verify/ref.png');
  insert into public.generations(id, character_id, owner, provider, pose, status, result_path, visibility)
    values (work, character, member, 'openai', '{}', 'done', 'verify/result.png', 'composition');

  if (select title from public.generations where id = work) is not null then
    raise exception 'title is not null by default';
  end if;

  update public.generations set title = repeat('가', 40) where id = work;
  foreach bad in array array['', ' 앞 공백', '뒤 공백 ', repeat('가', 41), E'두\n줄', E'두\r줄', E'탭\t안', E'두\u2028줄'] loop
    begin
      update public.generations set title = bad where id = work;
      raise exception 'bad title accepted: %', to_json(bad);
    exception when check_violation then null;
    end;
  end loop;

  -- Letters that appear in the pattern's escapes must stay allowed.
  update public.generations set title = 'verify-private-title u 2028 n r t' where id = work;
  if not exists (select 1 from public.creator_works_page_v2(member) w where w.id = work)
    or exists (select 1 from public.creator_works_page_v2(member) w where to_jsonb(w)::text like '%verify-private-title%') then
    raise exception 'public works carry the title';
  end if;
  update public.generations set title = null where id = work;

  if has_column_privilege('anon', 'public.generations', 'title', 'select')
    or has_column_privilege('anon', 'public.generations', 'title', 'update')
    or has_column_privilege('authenticated', 'public.generations', 'title', 'update')
    or not has_column_privilege('service_role', 'public.generations', 'title', 'update') then
    raise exception 'wrong title permissions';
  end if;
  raise notice 'VERIFY_OK';
end $$;

rollback;
