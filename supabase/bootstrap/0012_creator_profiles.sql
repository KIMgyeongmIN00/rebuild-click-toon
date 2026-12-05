-- Public creator profiles (QA-10, 2026-12-05).
-- See docs/rebuild/features/feed/2026-12-05-qa-10-creator-profile.md.
-- Requires supabase/migrations/0015 + 0016 (saved_poses, generations.visibility).
-- Additive only: a new table, three functions and a public "avatars" bucket.
--   * Each member gets a random public_id (10 hex characters, not derived from the auth id).
--     Public pages and APIs use it; user_id never leaves the server.
--   * nickname is optional and unique without case. Without one the app shows "작가 <4 chars>".
--   * avatar_path points into the public "avatars" bucket as <public_id>/<random>.webp|jpg.
--   * Rows are made for every existing member here, and later on demand by ensure_creator_profiles.

create table if not exists public.creator_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  public_id text not null unique check (public_id ~ '^[0-9a-f]{10}$'),
  nickname text check (nickname is null or nickname ~ '^[가-힣A-Za-z0-9_]{2,12}$'),
  avatar_path text check (avatar_path is null or avatar_path ~ '^[0-9a-f]{10}/[0-9a-f]{16}\.(webp|jpg)$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists creator_profiles_nickname_key on public.creator_profiles (lower(nickname)) where nickname is not null;

alter table public.creator_profiles enable row level security;
revoke all on public.creator_profiles from public, anon, authenticated;
grant all on public.creator_profiles to service_role;

create or replace function public.creator_profiles_touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := pg_catalog.now();
  return new;
end $$;
drop trigger if exists creator_profiles_touch on public.creator_profiles;
create trigger creator_profiles_touch before update on public.creator_profiles
  for each row execute function public.creator_profiles_touch();

-- A fresh random public id. Random bytes, so nothing about the member can be read back from it.
create or replace function public.new_creator_public_id() returns text
language plpgsql volatile security definer set search_path = '' as $$
declare candidate text;
begin
  loop
    candidate := substr(replace(gen_random_uuid()::text, '-', ''), 1, 10);
    exit when not exists (select 1 from public.creator_profiles c where c.public_id = candidate);
  end loop;
  return candidate;
end $$;

-- Profiles of the given members, made first for members who have none yet.
-- The server calls it for the authors on a feed page (at most 100 at a time).
create or replace function public.ensure_creator_profiles(p_users uuid[])
returns table (user_id uuid, public_id text, nickname text, avatar_path text)
language plpgsql volatile security definer set search_path = '' as $$
#variable_conflict use_column
declare member uuid;
begin
  if coalesce(cardinality(p_users), 0) > 100 then raise exception 'TOO_MANY_USERS'; end if;
  foreach member in array coalesce(p_users, '{}'::uuid[]) loop
    if member is not null
      and not exists (select 1 from public.creator_profiles c where c.user_id = member)
      and exists (select 1 from auth.users a where a.id = member) then
      insert into public.creator_profiles (user_id, public_id) values (member, public.new_creator_public_id())
        on conflict on constraint creator_profiles_pkey do nothing;
    end if;
  end loop;
  return query select c.user_id, c.public_id, c.nickname, c.avatar_path
    from public.creator_profiles c where c.user_id = any(coalesce(p_users, '{}'::uuid[]));
end $$;

-- One creator's public works, newest first: the same rules as feed_items (0016), for one owner.
--   * saved poses that are not deleted and not private;
--   * results that are public, finished and have a picture, unless a public saved pose
--     already shows that picture ("결과 그림과 함께 공개"), so nothing is listed twice.
create or replace function public.creator_works(p_owner uuid, p_limit int default 24, p_before timestamptz default null)
returns table (kind text, id uuid, owner uuid, name text, scope text, data jsonb, tags text[], description text,
  thumb_path text, visibility text, result_generation_id uuid, result_path text, created_at timestamptz,
  uses_7d bigint, likes bigint)
language sql stable security definer set search_path = '' as $$
  with items as (
    select 'pose'::text as kind, s.id, s.owner, s.name, s.scope, s.data, s.tags, s.description, s.thumb_path, s.visibility,
      s.result_generation_id, null::text as result_path, s.created_at, 'saved:' || s.id as use_key
    from public.saved_poses s
    where s.owner = p_owner and s.deleted_at is null and s.visibility <> 'private'
    union all
    select 'result', g.id, g.owner, null, 'scene', g.pose, '{}'::text[], null, null, g.visibility,
      g.id, g.result_path, coalesce(g.published_at, g.created_at), 'result:' || g.id
    from public.generations g
    where g.owner = p_owner and g.visibility <> 'private' and g.status = 'done' and g.result_path is not null
      and not exists (select 1 from public.saved_poses s where s.result_generation_id = g.id and s.deleted_at is null and s.visibility = 'with_image')
  )
  select i.kind, i.id, i.owner, i.name, i.scope, i.data, i.tags, i.description, i.thumb_path, i.visibility,
    i.result_generation_id, i.result_path, i.created_at, coalesce(u7.n, 0), coalesce(l.n, 0)
  from items i
  left join lateral (select count(*) n from public.composition_uses u where u.composition_key = i.use_key and u.created_at > now() - interval '7 days') u7 on true
  left join lateral (
    select count(*) n from (
      select 1 from public.composition_likes k where i.kind = 'pose' and k.saved_pose_id = i.id
      union all
      select 1 from public.generation_likes k where i.kind = 'result' and k.generation_id = i.id
    ) x
  ) l on true
  where p_before is null or i.created_at < p_before
  order by i.created_at desc, i.id
  limit least(greatest(coalesce(p_limit, 24), 1), 60);
$$;

-- Existing members get their profile now (new ones get it on first need).
insert into public.creator_profiles (user_id, public_id)
  select u.id, public.new_creator_public_id() from auth.users u
  on conflict on constraint creator_profiles_pkey do nothing;

-- Profile pictures: public read by URL (no listing: storage.objects has no select policy for it),
-- written only by the server with the service role. 100 KB, WebP or JPEG.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('avatars', 'avatars', true, 102400, array['image/webp', 'image/jpeg'])
  on conflict (id) do nothing;

revoke all on function public.creator_profiles_touch() from public, anon, authenticated;
revoke all on function public.new_creator_public_id() from public, anon, authenticated;
revoke all on function public.ensure_creator_profiles(uuid[]) from public, anon, authenticated;
revoke all on function public.creator_works(uuid, int, timestamptz) from public, anon, authenticated;
grant execute on function public.new_creator_public_id() to service_role;
grant execute on function public.ensure_creator_profiles(uuid[]) to service_role;
grant execute on function public.creator_works(uuid, int, timestamptz) to service_role;
