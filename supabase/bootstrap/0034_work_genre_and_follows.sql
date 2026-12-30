-- The home feed's genre filter and its 인기 ranking by how many people followed a work.
-- Additive; needs migrations 0016 and bootstrap 0001. The app works without it (old ranking, no genres).
begin;

-- Genre of a finished picture. Ids are shared with lib/feed/genres.ts: add, never rename.
alter table public.generations add column if not exists genre text
  check (genre in ('daily', 'romance', 'school', 'office', 'fantasy', 'martial', 'action', 'sf', 'horror', 'sports'));

-- One row per picture that was made from someone else's public work. It counts once the picture is
-- done, and once per person and work. source_id has no foreign key: a pose or a result.
create table if not exists public.generation_follows (
  generation_id uuid primary key references public.generations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  source_kind text not null check (source_kind in ('result', 'pose')),
  source_id uuid not null,
  -- full: every setting of the work; composition: its poses and camera.
  mode text not null check (mode in ('full', 'composition')),
  character_changed boolean not null,
  edited boolean not null,
  created_at timestamptz not null default now()
);
create index if not exists generation_follows_source_idx on public.generation_follows(source_kind, source_id, created_at desc);
create index if not exists generation_follows_user_idx on public.generation_follows(user_id);
alter table public.generation_follows enable row level security;
revoke all on table public.generation_follows from public, anon, authenticated, service_role;
grant select on table public.generation_follows to service_role;

-- True when it was recorded. Only for my own picture, from someone else's work that is public now.
create or replace function public.record_generation_follow(
  p_owner uuid, p_generation uuid, p_source_kind text, p_source_id uuid, p_mode text, p_character_changed boolean, p_edited boolean
) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.generations g where g.id = p_generation and g.owner = p_owner and g.kind = 'pose') then return false; end if;
  if not (case p_source_kind
    when 'result' then exists (select 1 from public.generations g where g.id = p_source_id and g.owner <> p_owner and g.status = 'done' and g.visibility <> 'private')
    when 'pose' then exists (select 1 from public.saved_poses s where s.id = p_source_id and s.owner <> p_owner and s.deleted_at is null and s.visibility <> 'private')
    else false end) then return false; end if;
  insert into public.generation_follows(generation_id, user_id, source_kind, source_id, mode, character_changed, edited)
  values (p_generation, p_owner, p_source_kind, p_source_id, p_mode, coalesce(p_character_changed, true), coalesce(p_edited, false))
  on conflict (generation_id) do nothing;
  return true;
end $$;

-- The columns of feed_items (0016), with `uses_7d` holding the followers in the period, so the
-- app reads both the same way. p_sort: 'latest' pages by p_before, 'popular' by p_offset.
create or replace function public.feed_items_v2(
  p_sort text, p_period text default 'all', p_genre text default null,
  p_limit integer default 20, p_offset integer default 0, p_before timestamptz default null
) returns table (kind text, id uuid, owner uuid, name text, scope text, data jsonb, tags text[], description text,
  thumb_path text, visibility text, result_generation_id uuid, result_path text, created_at timestamptz,
  uses_7d bigint, likes bigint, score bigint)
language sql stable security definer set search_path = '' as $$
  with items as (
    select 'pose'::text as kind, s.id, s.owner, s.name, s.scope, s.data, s.tags, s.description, s.thumb_path, s.visibility,
      s.result_generation_id, null::text as result_path, s.created_at, g.genre
    from public.saved_poses s left join public.generations g on g.id = s.result_generation_id
    where s.deleted_at is null and s.visibility <> 'private'
    union all
    select 'result', g.id, g.owner, null, 'scene', g.pose, '{}'::text[], null, null, g.visibility,
      g.id, g.result_path, coalesce(g.published_at, g.created_at), g.genre
    from public.generations g
    where g.visibility <> 'private' and g.status = 'done' and g.result_path is not null
      and not exists (select 1 from public.saved_poses s where s.result_generation_id = g.id and s.deleted_at is null and s.visibility = 'with_image')
  ), followers as (
    select f.source_kind, f.source_id, count(distinct f.user_id) as n
    from public.generation_follows f join public.generations g on g.id = f.generation_id and g.status = 'done'
    where p_sort <> 'popular' or f.created_at > case p_period
      when 'week' then pg_catalog.now() - interval '7 days'
      when 'month' then pg_catalog.now() - interval '30 days' else '-infinity'::timestamptz end
    group by 1, 2
  )
  select i.kind, i.id, i.owner, i.name, i.scope, i.data, i.tags, i.description, i.thumb_path, i.visibility,
    i.result_generation_id, i.result_path, i.created_at, coalesce(f.n, 0), coalesce(l.n, 0), coalesce(f.n, 0)
  from items i
  left join followers f on f.source_kind = i.kind and f.source_id = i.id
  left join lateral (
    select count(*) n from (
      select 1 from public.composition_likes k where i.kind = 'pose' and k.saved_pose_id = i.id
      union all
      select 1 from public.generation_likes k where i.kind = 'result' and k.generation_id = i.id
    ) x
  ) l on true
  where (p_genre is null or i.genre = p_genre) and (p_before is null or i.created_at < p_before)
  order by case when p_sort = 'popular' then coalesce(f.n, 0) else 0 end desc, i.created_at desc, i.id desc
  limit least(greatest(p_limit, 1), 60) offset least(greatest(p_offset, 0), 1000);
$$;

revoke all on function public.record_generation_follow(uuid, uuid, text, uuid, text, boolean, boolean) from public, anon, authenticated, service_role;
revoke all on function public.feed_items_v2(text, text, text, integer, integer, timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.record_generation_follow(uuid, uuid, text, uuid, text, boolean, boolean) to service_role;
grant execute on function public.feed_items_v2(text, text, text, integer, integer, timestamptz) to service_role;

commit;
