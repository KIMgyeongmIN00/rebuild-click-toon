-- Run after 0014. Everything is rolled back.
begin;

do $$
declare
  member uuid := 'f1400000-0000-4000-8000-000000000001';
  other_member uuid := 'f1400000-0000-4000-8000-000000000002';
  character uuid := 'f1400000-0000-4000-8000-000000000010';
  newest uuid := 'f1400000-0000-4000-8000-000000000013';
  tied uuid := 'f1400000-0000-4000-8000-000000000012';
  oldest uuid := 'f1400000-0000-4000-8000-000000000011';
  anchor timestamptz := '2026-12-07T00:00:00.123456Z';
begin
  insert into auth.users(id) values (member), (other_member);
  insert into public.characters(id, owner, name, ref_path) values (character, member, 'verify', 'verify/ref.png');
  insert into public.generations(id, character_id, owner, provider, pose, status, result_path, visibility, created_at)
    values (tied, character, member, 'openai', '{}', 'done', 'verify/result.png', 'composition', anchor);
  insert into public.saved_poses(id, owner, name, scope, data, visibility, created_at)
    values (newest, member, 'newest', 'figure', '{}', 'composition', anchor),
      (oldest, member, 'oldest', 'figure', '{}', 'composition', anchor - interval '1 microsecond'),
      ('f1400000-0000-4000-8000-000000000014', member, 'private', 'figure', '{}', 'private', anchor),
      ('f1400000-0000-4000-8000-000000000015', other_member, 'other', 'figure', '{}', 'composition', anchor);

  if (select array_agg(id) from public.creator_works_page_v2(member, 1)) is distinct from array[newest]
    or (select array_agg(id) from public.creator_works_page_v2(member, 1, anchor, newest)) is distinct from array[tied]
    or (select array_agg(id) from public.creator_works_page_v2(member, 1, anchor, tied)) is distinct from array[oldest]
    or exists (select 1 from public.creator_works_page_v2(member, 1, anchor - interval '1 microsecond', oldest)) then
    raise exception 'cursor skipped or duplicated a work';
  end if;
  if (select array_agg(id) from public.creator_works_page_v2(member, 24, anchor)) is distinct from array[oldest] then
    raise exception 'legacy cursor behavior changed';
  end if;
  if to_regprocedure('public.creator_works(uuid,int,timestamptz)') is null
    or has_function_privilege('anon', 'public.creator_works_page_v2(uuid,int,timestamptz,uuid)', 'execute')
    or has_function_privilege('authenticated', 'public.creator_works_page_v2(uuid,int,timestamptz,uuid)', 'execute')
    or not has_function_privilege('service_role', 'public.creator_works_page_v2(uuid,int,timestamptz,uuid)', 'execute') then
    raise exception 'RPC signature or grants incorrect';
  end if;
  raise notice 'VERIFY_OK';
end $$;

rollback;
