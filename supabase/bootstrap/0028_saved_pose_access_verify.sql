-- Run after 0028. Rolled back.
begin;
do $$
declare
  member constant uuid := 'f2800000-0000-4000-8000-000000000001';
  other constant uuid := 'f2800000-0000-4000-8000-000000000002';
  cast_id constant uuid := 'f2800000-0000-4000-8000-000000000011';
  shown constant uuid := 'f2800000-0000-4000-8000-000000000021';
  kept constant uuid := 'f2800000-0000-4000-8000-000000000022';
  failed constant uuid := 'f2800000-0000-4000-8000-000000000023';
  linked constant uuid := 'f2800000-0000-4000-8000-000000000031';
  still constant uuid := 'f2800000-0000-4000-8000-000000000032';
  t text; r text; p text; refused boolean;
begin
  insert into auth.users(id) values (member), (other);
  insert into public.characters(id, owner, name, ref_path) values (cast_id, member, 'v28', 'v28/ref.png');
  insert into public.generations(id, character_id, owner, provider, kind, status, pose, render_path, result_path) values
    (shown, cast_id, member, 'openai', 'pose', 'done', '{}', 'v28/a.png', 'v28/a.png'),
    (kept, cast_id, member, 'openai', 'pose', 'done', '{}', 'v28/b.png', 'v28/b.png'),
    (failed, cast_id, member, 'openai', 'pose', 'failed', '{}', 'v28/c.png', null);

  -- Browser roles have no access at all; the server role keeps everything it uses.
  foreach t in array array['saved_poses', 'pose_collections', 'composition_likes', 'generation_likes'] loop
    foreach p in array array['select', 'insert', 'update', 'delete'] loop
      foreach r in array array['anon', 'authenticated'] loop
        if has_table_privilege(r, 'public.' || t, p) then raise exception '% may % %', r, p, t; end if;
      end loop;
      if not has_table_privilege('service_role', 'public.' || t, p) then raise exception 'service_role lost % on %', p, t; end if;
    end loop;
  end loop;
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'saved_poses' and policyname = 'saved_poses_public_read')
  then raise exception 'public read policy remains'; end if;

  -- A link must be the owner's own finished result, on insert and when it changes.
  insert into public.saved_poses(id, owner, name, scope, data, visibility, result_generation_id) values
    (linked, member, 'v28', 'scene', '{}', 'with_image', shown), (still, member, 'v28', 'scene', '{}', 'with_image', kept);
  refused := false;
  begin insert into public.saved_poses(owner, name, scope, data, visibility, result_generation_id) values (other, 'v28', 'scene', '{}', 'with_image', kept);
  exception when others then refused := sqlerrm = 'RESULT_NOT_OWNED'; end;
  if not refused then raise exception 'another member''s result linked'; end if;
  refused := false;
  begin update public.saved_poses set result_generation_id = failed where id = still;
  exception when others then refused := sqlerrm = 'RESULT_NOT_OWNED'; end;
  if not refused then raise exception 'unfinished result linked'; end if;
  refused := false;
  begin update public.saved_poses set owner = other where id = still;
  exception when others then refused := sqlerrm = 'RESULT_NOT_OWNED'; end;
  if not refused then raise exception 'linked pose moved to another member'; end if;

  -- Deleting a result unlinks only its own poses, and they can still be deleted.
  delete from public.generations where id = shown;
  if (select count(*) from public.saved_poses where id = linked and result_generation_id is null and visibility = 'composition') <> 1
    or (select count(*) from public.saved_poses where id = still and result_generation_id = kept and visibility = 'with_image') <> 1
  then raise exception 'unlink'; end if;
  update public.saved_poses set deleted_at = now() where id = linked;
  update public.saved_poses set deleted_at = now() where id = still;
  if (select count(*) from public.saved_poses where id in (linked, still) and deleted_at is not null) <> 2 then raise exception 'pose not deleted'; end if;

  -- Leaving still removes results and poses together.
  insert into public.saved_poses(owner, name, scope, data, visibility, result_generation_id) values (member, 'v28', 'scene', '{}', 'with_image', kept);
  if public.delete_account_v2(member, true) <> 'deleted' then raise exception 'account deletion'; end if;
  if exists (select 1 from public.saved_poses where owner = member) or exists (select 1 from public.generations where owner = member)
  then raise exception 'rows left after account deletion'; end if;
end $$;
select 'VERIFY_OK' as result;
rollback;
