-- Keep application paths stable as objects move to opaque keys in private R2.
create table public.image_object_map (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  source_bucket text not null check (source_bucket in ('refs', 'renders', 'results', 'pose-thumbs', 'avatars')),
  source_path text not null check (source_path <> ''),
  r2_key text unique,
  content_type text,
  byte_size bigint check (byte_size >= 0),
  sha256 text check (sha256 ~ '^[0-9a-f]{64}$'),
  source_version text,
  copy_state text not null check (copy_state in ('verified', 'deleted')),
  verified_at timestamptz,
  unique (source_bucket, source_path),
  check (r2_key is null or r2_key ~ (
    '^' || source_bucket || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|jpeg|webp|bin)$'
  )),
  check (copy_state = 'deleted' or (
    r2_key is not null and content_type is not null and content_type <> ''
    and sha256 is not null and byte_size is not null and verified_at is not null
  ))
);
create index image_object_map_source_prefix on public.image_object_map(source_bucket, source_path text_pattern_ops);
alter table public.image_object_map enable row level security;
revoke all on table public.image_object_map from public, anon, authenticated;
grant select, insert, update, delete on table public.image_object_map to service_role;

-- A verified native upload supersedes a copied object. Record the predecessor within
-- the same row lock, so concurrent uploads each remove only the object they replaced.
create function public.publish_image_object(
  p_bucket text, p_path text, p_r2_key text, p_content_type text, p_size bigint, p_sha256 text, p_upsert boolean
) returns table (published boolean, previous_r2_key text)
language plpgsql security definer set search_path = '' as $$
declare
  existing public.image_object_map%rowtype;
  inserted uuid;
begin
  loop
    select * into existing from public.image_object_map
      where source_bucket = p_bucket and source_path = p_path for update;
    if found then
      if existing.copy_state = 'deleted' or not coalesce(p_upsert, false) then
        return query select false, null::text;
        return;
      end if;
      update public.image_object_map set r2_key = p_r2_key, content_type = p_content_type,
        byte_size = p_size, sha256 = p_sha256, source_version = null, verified_at = pg_catalog.now()
        where id = existing.id;
      return query select true, existing.r2_key;
      return;
    end if;
    insert into public.image_object_map
      (source_bucket, source_path, r2_key, content_type, byte_size, sha256, copy_state, verified_at)
      values (p_bucket, p_path, p_r2_key, p_content_type, p_size, p_sha256, 'verified', pg_catalog.now())
      on conflict (source_bucket, source_path) do nothing
      returning id into inserted;
    if inserted is not null then
      return query select true, null::text;
      return;
    end if;
  end loop;
end $$;

-- Tombstones also cover unmapped objects, so a concurrent copy cannot resurrect a
-- deleted path. Keep any previous key available for a storage deletion retry.
create function public.tombstone_image_objects(p_bucket text, p_paths text[]) returns setof text
language sql security definer set search_path = '' as $$
  insert into public.image_object_map as objects(source_bucket, source_path, copy_state)
    select p_bucket, path, 'deleted'
    from (select distinct path from unnest(p_paths) paths(path) where path <> '') unique_paths
    order by path
    on conflict (source_bucket, source_path) do update set copy_state = 'deleted'
    returning objects.r2_key;
$$;

-- The opaque mapping never grants access. The currently authenticated user's
-- checked domain row must still reference this exact logical image path.
create function public.image_owner_can_read(p_bucket text, p_path text, p_owner uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case p_bucket
    when 'refs' then exists (
      select 1 from public.characters c
      where c.owner = p_owner and c.deleted_at is null and (c.ref_path = p_path or c.thumb_path = p_path)
      union all
      select 1 from public.character_assets a
      join public.characters c on c.id = a.character_id and c.owner = a.owner
      where a.owner = p_owner and c.deleted_at is null and a.path = p_path
    )
    when 'results' then exists (
      select 1 from public.generations g
      where g.owner = p_owner and g.status = 'done' and g.result_path is not null
        and (g.result_path = p_path or p_path = g.owner::text || '/' || g.id::text || '.thumb.webp')
    )
    when 'pose-thumbs' then exists (
      select 1 from public.saved_poses s where s.owner = p_owner and s.deleted_at is null and s.thumb_path = p_path
    )
    else false
  end;
$$;

create function public.private_image_source(p_id uuid, p_owner uuid) returns setof public.image_object_map
language sql stable security definer set search_path = '' as $$
  select m.* from public.image_object_map m
  where m.id = p_id and m.copy_state = 'verified'
    and public.image_owner_can_read(m.source_bucket, m.source_path, p_owner);
$$;

revoke all on function public.private_image_source(uuid,uuid) from public, anon, authenticated;
grant execute on function public.private_image_source(uuid,uuid) to service_role;
revoke all on function public.publish_image_object(text,text,text,text,bigint,text,boolean) from public, anon, authenticated;
revoke all on function public.tombstone_image_objects(text,text[]) from public, anon, authenticated;
revoke all on function public.image_owner_can_read(text,text,uuid) from public, anon, authenticated;
grant execute on function public.publish_image_object(text,text,text,text,bigint,text,boolean) to service_role;
grant execute on function public.tombstone_image_objects(text,text[]) to service_role;
grant execute on function public.image_owner_can_read(text,text,uuid) to service_role;
