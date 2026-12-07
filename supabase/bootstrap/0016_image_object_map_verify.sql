-- Run after 0016; everything is rolled back.
begin;
do $$
declare
  owner_one constant uuid := 'f1600000-0000-4000-8000-000000000001';
  owner_two constant uuid := 'f1600000-0000-4000-8000-000000000002';
  character constant uuid := 'f1600000-0000-4000-8000-000000000003';
  original constant text := 'fixture-0016/front.webp';
  first_key constant text := 'refs/f1600000-0000-4000-8000-000000000004.webp';
  next_key constant text := 'refs/f1600000-0000-4000-8000-000000000005.webp';
  fixture_sha constant text := repeat('a', 64);
  map_id uuid;
begin
  insert into auth.users(id) values (owner_one), (owner_two);
  insert into public.characters(id, owner, name, ref_path) values (character, owner_one, 'verify', original);

  if not public.image_owner_can_read('refs', original, owner_one)
    or public.image_owner_can_read('refs', original, owner_two)
    or public.image_owner_can_read('avatars', original, owner_one) then
    raise exception 'image scope check failed';
  end if;
  if not (select published from public.publish_image_object('refs', original, first_key, 'image/webp', 2, fixture_sha, false))
    or (select published from public.publish_image_object('refs', original, next_key, 'image/webp', 2, fixture_sha, false))
  then raise exception 'image publish or duplicate check failed'; end if;
  select id into map_id from public.image_object_map where source_bucket = 'refs' and source_path = original;
  if not exists (select 1 from public.private_image_source(map_id, owner_one))
    or exists (select 1 from public.private_image_source(map_id, owner_two)) then
    raise exception 'private image key bypassed ownership';
  end if;
  if (select previous_r2_key from public.publish_image_object('refs', original, next_key, 'image/webp', 2, fixture_sha, true))
    is distinct from first_key then raise exception 'wrong predecessor'; end if;
  if (select array_agg(key) from public.tombstone_image_objects('refs', array[original]) key)
    is distinct from array[next_key] then raise exception 'wrong tombstone key'; end if;
  if (select published from public.publish_image_object('refs', original, first_key, 'image/webp', 2, fixture_sha, true))
    then raise exception 'tombstone resurrected'; end if;
  perform public.tombstone_image_objects('refs', array['legacy-0016/old.webp']);
  if not exists (select 1 from public.image_object_map where source_bucket = 'refs' and
    source_path = 'legacy-0016/old.webp' and copy_state = 'deleted' and r2_key is null)
  then raise exception 'missing tombstone for unmapped object'; end if;

  update public.characters set deleted_at = now() where id = character;
  if public.image_owner_can_read('refs', original, owner_one) then raise exception 'deleted character leaked'; end if;
  if not (select relrowsecurity from pg_class where oid = 'public.image_object_map'::regclass)
    or has_table_privilege('anon', 'public.image_object_map', 'select')
    or has_table_privilege('authenticated', 'public.image_object_map', 'select')
    or has_function_privilege('anon', 'public.image_owner_can_read(text,text,uuid)', 'execute')
    or has_function_privilege('authenticated', 'public.publish_image_object(text,text,text,text,bigint,text,boolean)', 'execute')
    or has_function_privilege('authenticated', 'public.tombstone_image_objects(text,text[])', 'execute')
    or not has_function_privilege('service_role', 'public.image_owner_can_read(text,text,uuid)', 'execute')
  then raise exception 'wrong image map permissions'; end if;

  raise notice 'VERIFY_OK';
end $$;
rollback;
