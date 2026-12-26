-- Saved poses, collections and likes: only the server reads and writes them, and deleting a
-- result unlinks it from the poses that showed it. Requires migrations/0015 and 0016.
begin;

-- 1. The app reaches these tables through the API with the service role. Without this, a member
--    could write their own rows directly and skip the consent, collection and size checks, and
--    anyone could read the owner id of a public pose.
drop policy if exists saved_poses_public_read on public.saved_poses;
revoke all on public.saved_poses, public.pose_collections, public.composition_likes, public.generation_likes
  from public, anon, authenticated;
grant all on public.saved_poses, public.pose_collections, public.composition_likes, public.generation_likes to service_role;

-- 2. Same check as before, now holding the result: a result deleted at the same moment waits,
--    so its delete trigger below sees the new link.
create or replace function public.saved_pose_result_is_own() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.result_generation_id is null then return new; end if;
  perform 1 from public.generations g where g.id = new.result_generation_id and g.owner = new.owner and g.status = 'done' for key share;
  if not found then raise exception 'RESULT_NOT_OWNED'; end if;
  return new;
end $$;

-- 3. The picture is gone, so the pose keeps sharing its composition only. A link left behind made
--    the check above refuse every later update, including deleting the pose.
create function public.unlink_saved_pose_result() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.saved_poses set result_generation_id = null, visibility = 'composition', updated_at = pg_catalog.now()
    where result_generation_id = old.id;
  return null;
end $$;
revoke all on function public.unlink_saved_pose_result(), public.saved_pose_result_is_own() from public, anon, authenticated;
create index if not exists saved_poses_result_idx on public.saved_poses(result_generation_id) where result_generation_id is not null;
create trigger generations_unlink_saved_poses after delete on public.generations
  for each row execute function public.unlink_saved_pose_result();

-- 4. Poses already left behind by a deleted result.
update public.saved_poses s set result_generation_id = null, visibility = 'composition', updated_at = pg_catalog.now()
  where s.result_generation_id is not null
    and not exists (select 1 from public.generations g where g.id = s.result_generation_id);

commit;
