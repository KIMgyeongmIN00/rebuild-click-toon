-- 내 그림체: pictures a member drew, kept to be copied as a drawing style. Pictures stay private.
begin;

create table public.drawing_styles (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  owner uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 20 and name = btrim(name)),
  -- Logical paths in the private 'refs' bucket, in the order the member added them.
  paths text[] not null check (cardinality(paths) between 1 and 3 and array_position(paths, null) is null),
  -- When the member said that every picture is theirs to use.
  rights_confirmed_at timestamptz not null default pg_catalog.now(),
  created_at timestamptz not null default pg_catalog.now()
);
create index drawing_styles_owner_idx on public.drawing_styles(owner, created_at);
alter table public.drawing_styles enable row level security;
revoke all on table public.drawing_styles from public, anon, authenticated, service_role;
grant select, update, delete on table public.drawing_styles to service_role;

-- At most five per account, also when two requests arrive together.
create function public.create_drawing_style(p_owner uuid, p_name text, p_paths text[])
returns public.drawing_styles
language plpgsql security definer set search_path = '' as $$
declare
  made public.drawing_styles%rowtype;
begin
  perform 1 from auth.users where id = p_owner for update;
  if not found then raise exception 'OWNER_NOT_FOUND'; end if;
  if (select count(*) from public.drawing_styles s where s.owner = p_owner) >= 5 then
    raise exception 'DRAWING_STYLE_LIMIT';
  end if;
  insert into public.drawing_styles(owner, name, paths) values (p_owner, p_name, p_paths) returning * into made;
  return made;
end;
$$;
revoke all on function public.create_drawing_style(uuid, text, text[]) from public, anon, authenticated;
grant execute on function public.create_drawing_style(uuid, text, text[]) to service_role;

-- Pictures taken out of a style, or of a deleted style or account, go to the existing file cleanup.
-- It waits, so that a picture being drawn right now can still read them.
create function public.queue_drawing_style_cleanup() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.account_object_cleanup(bucket, object_path, is_folder, run_after)
    select 'refs', old_path, false, pg_catalog.clock_timestamp() + interval '20 minutes'
    from unnest(old.paths) old_path
    where tg_op = 'DELETE' or old_path <> all (new.paths)
    on conflict (bucket, object_path, is_folder) do nothing;
  return null;
end;
$$;
revoke all on function public.queue_drawing_style_cleanup() from public, anon, authenticated;
create trigger drawing_styles_cleanup after update of paths or delete on public.drawing_styles
  for each row execute function public.queue_drawing_style_cleanup();

-- 0016's function with one more case: the owner of a style may read its pictures.
create or replace function public.image_owner_can_read(p_bucket text, p_path text, p_owner uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case p_bucket
    when 'refs' then exists (
      select 1 from public.characters c
      where c.owner = p_owner and c.deleted_at is null and (c.ref_path = p_path or c.thumb_path = p_path)
      union all
      select 1 from public.character_assets a
      join public.characters c on c.id = a.character_id and c.owner = a.owner
      where a.owner = p_owner and c.deleted_at is null and a.path = p_path
      union all
      select 1 from public.drawing_styles s where s.owner = p_owner and p_path = any (s.paths)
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
revoke all on function public.image_owner_can_read(text,text,uuid) from public, anon, authenticated;
grant execute on function public.image_owner_can_read(text,text,uuid) to service_role;

commit;
