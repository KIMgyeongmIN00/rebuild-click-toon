-- Run after 0037. All fixtures roll back. Prints VERIFY_OK. Does not depend on existing data.
begin;

do $$
declare
  member uuid := gen_random_uuid(); hero uuid := gen_random_uuid(); scene uuid := gen_random_uuid(); picture uuid := gen_random_uuid(); made uuid;
begin
  if exists (select 1 from public.generations where kind = 'concept' and visibility <> 'private') then raise exception 'a character picture is still public'; end if;
  insert into auth.users(id) values (member);
  insert into public.characters(id, owner, name, ref_path) values (hero, member, 'verify 37', 'verify-37/h.png');
  foreach made in array array[scene, picture] loop
    insert into public.generations(id, owner, character_id, provider, status, kind, pose, visibility)
      values (made, member, hero, 'openai', 'queued', case when made = scene then 'pose' else 'concept' end, '{}', 'private');
    update public.generations set status = 'done', result_path = 'verify-37/' || made || '.png', model = 'm' where id = made;
  end loop;

  update public.generations set visibility = 'with_image' where id = scene;
  if (select visibility from public.generations where id = scene) <> 'with_image' then raise exception 'a scene cannot be published'; end if;
  begin update public.generations set visibility = 'with_image' where id = picture; raise exception 'character picture published'; exception when check_violation then null; end;
  begin update public.generations set visibility = 'composition' where id = picture; raise exception 'character picture shared'; exception when check_violation then null; end;

  insert into public.saved_poses(owner, name, scope, data, visibility, result_generation_id) values (member, 'verify 37', 'scene', '{}', 'with_image', scene);
  begin
    insert into public.saved_poses(owner, name, scope, data, visibility, result_generation_id) values (member, 'verify 37', 'scene', '{}', 'with_image', picture);
    raise exception 'character picture shown with a pose';
  exception when raise_exception then if sqlerrm <> 'RESULT_NOT_OWNED' then raise; end if; end;
  raise notice 'VERIFY_OK';
end $$;
select 'VERIFY_OK' as result;

rollback;
