-- Run after 0012. Everything is rolled back. Prints VERIFY_OK.
-- Fixtures use their own users, so the assertions do not depend on existing rows.
begin;
insert into auth.users(id) values
  ('f1200000-0000-4000-8000-000000000001'),
  ('f1200000-0000-4000-8000-000000000002');
do $$
declare
  member uuid := 'f1200000-0000-4000-8000-000000000001';
  other uuid := 'f1200000-0000-4000-8000-000000000002';
  ch uuid := 'f1200000-0000-4000-8000-000000000010';
  pose_public uuid := 'f1200000-0000-4000-8000-000000000011';
  pose_private uuid := 'f1200000-0000-4000-8000-000000000012';
  pose_deleted uuid := 'f1200000-0000-4000-8000-000000000013';
  pose_with_image uuid := 'f1200000-0000-4000-8000-000000000014';
  result_public uuid := 'f1200000-0000-4000-8000-000000000021';
  result_private uuid := 'f1200000-0000-4000-8000-000000000022';
  result_shown_by_pose uuid := 'f1200000-0000-4000-8000-000000000023';
  result_pending uuid := 'f1200000-0000-4000-8000-000000000024';
  first_id text;
  n int;
  failed boolean;
begin
  -- 1. ensure_creator_profiles makes one row per member with a random hex public id, and is stable.
  perform public.ensure_creator_profiles(array[member, other, gen_random_uuid()]);
  select public_id into first_id from public.creator_profiles where user_id = member;
  if first_id !~ '^[0-9a-f]{10}$' then raise exception 'public_id shape'; end if;
  if first_id = replace(member::text, '-', '') or position(first_id in replace(member::text, '-', '')) > 0 then
    raise exception 'public_id derived from user id';
  end if;
  perform public.ensure_creator_profiles(array[member]);
  if (select public_id from public.creator_profiles where user_id = member) <> first_id then raise exception 'public_id changed'; end if;
  select count(*) into n from public.creator_profiles where user_id in (member, other);
  if n <> 2 then raise exception 'expected 2 profiles, got %', n; end if;
  -- An id that is not a member gets no row.
  if exists (select 1 from public.creator_profiles c left join auth.users a on a.id = c.user_id where a.id is null) then
    raise exception 'profile without member';
  end if;
  begin
    perform public.ensure_creator_profiles(array(select gen_random_uuid() from generate_series(1, 101)));
    raise exception 'no limit';
  exception when others then
    if sqlerrm <> 'TOO_MANY_USERS' then raise; end if;
  end;

  -- 2. Nicknames: unique without case, shape checked by the table too.
  update public.creator_profiles set nickname = 'Verify_작가' where user_id = member;
  failed := false;
  begin
    update public.creator_profiles set nickname = 'verify_작가' where user_id = other;
  exception when unique_violation then failed := true;
  end;
  if not failed then raise exception 'nickname unique without case'; end if;
  failed := false;
  begin
    update public.creator_profiles set nickname = 'has space' where user_id = other;
  exception when check_violation then failed := true;
  end;
  if not failed then raise exception 'nickname shape'; end if;
  failed := false;
  begin
    update public.creator_profiles set avatar_path = 'f1200000-0000-4000-8000-000000000001/a.webp' where user_id = other;
  exception when check_violation then failed := true;
  end;
  if not failed then raise exception 'avatar path must not hold the user id'; end if;

  -- 3. creator_works lists only public, live works of that member, newest first, without duplicates.
  insert into public.characters(id, owner, name, ref_path) values (ch, member, 'verify', 'verify/ref.png');
  insert into public.generations(id, character_id, owner, provider, pose, status, result_path, visibility, created_at) values
    (result_public, ch, member, 'openai', '{}', 'done', 'verify/a.png', 'composition', now() - interval '1 hour'),
    (result_private, ch, member, 'openai', '{}', 'done', 'verify/b.png', 'private', now() - interval '2 hours'),
    (result_shown_by_pose, ch, member, 'openai', '{}', 'done', 'verify/c.png', 'with_image', now() - interval '3 hours'),
    (result_pending, ch, member, 'openai', '{}', 'queued', null, 'private', now() - interval '4 hours');
  insert into public.saved_poses(id, owner, name, scope, data, visibility, created_at) values
    (pose_public, member, 'public', 'figure', '{}', 'composition', now() - interval '30 minutes'),
    (pose_private, member, 'private', 'figure', '{}', 'private', now() - interval '40 minutes');
  insert into public.saved_poses(id, owner, name, scope, data, visibility, deleted_at) values
    (pose_deleted, member, 'deleted', 'figure', '{}', 'composition', now());
  insert into public.saved_poses(id, owner, name, scope, data, visibility, result_generation_id, created_at) values
    (pose_with_image, member, 'with image', 'figure', '{}', 'with_image', result_shown_by_pose, now() - interval '50 minutes');

  if (select array_agg(id order by created_at desc) from public.creator_works(member, 24, null))
    <> array[pose_public, pose_with_image, result_public] then
    raise exception 'creator_works: %', (select array_agg(id::text) from public.creator_works(member, 24, null));
  end if;
  if exists (select 1 from public.creator_works(other, 24, null)) then raise exception 'other member has no works'; end if;
  -- Paging: the page after the newest item starts with the next one.
  if (select array_agg(id) from public.creator_works(member, 1, now() - interval '35 minutes')) <> array[pose_with_image] then
    raise exception 'paging';
  end if;
  -- Private now: gone from the list at once.
  update public.generations set visibility = 'private' where id = result_public;
  if exists (select 1 from public.creator_works(member, 24, null) where id = result_public) then raise exception 'unpublished result listed'; end if;

  -- 4. Clients cannot read the table or call the functions.
  if has_table_privilege('anon', 'public.creator_profiles', 'select') or has_table_privilege('authenticated', 'public.creator_profiles', 'select') then
    raise exception 'table readable by clients';
  end if;
  if has_function_privilege('anon', 'public.ensure_creator_profiles(uuid[])', 'execute')
    or has_function_privilege('authenticated', 'public.creator_works(uuid, int, timestamptz)', 'execute') then
    raise exception 'functions callable by clients';
  end if;
  if not exists (select 1 from storage.buckets where id = 'avatars' and public) then raise exception 'avatars bucket'; end if;

  -- 5. Deleting the member deletes the profile.
  delete from auth.users where id = other;
  if exists (select 1 from public.creator_profiles where user_id = other) then raise exception 'profile kept after deletion'; end if;

  raise notice 'VERIFY_OK';
end $$;
rollback;
