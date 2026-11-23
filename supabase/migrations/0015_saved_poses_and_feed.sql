-- Saved poses and the public feed (2026-11-23). See docs/rebuild/db-design-2026-11-23.md.
-- Saved poses in the account (W14-W17), collections (W16), composition uses
-- for popular poses (H4) and the public feed with likes (H5).

create table if not exists public.pose_collections (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  created_at timestamptz not null default now(),
  unique (owner, name)
);

create table if not exists public.saved_poses (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  scope text not null check (scope in ('scene', 'figure', 'camera')),
  data jsonb not null,
  tags text[] not null default '{}' check (cardinality(tags) <= 8),
  collection_id uuid references public.pose_collections(id) on delete set null,
  thumb_path text,
  visibility text not null default 'private' check (visibility in ('private', 'composition', 'with_image')),
  result_generation_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  -- A picture can only be shown with "with_image".
  check (visibility = 'with_image' or result_generation_id is null)
);
create index if not exists saved_poses_owner_idx on public.saved_poses(owner, created_at desc) where deleted_at is null;
create index if not exists saved_poses_public_idx on public.saved_poses(created_at desc) where deleted_at is null and visibility <> 'private';

create table if not exists public.composition_uses (
  id bigint generated always as identity primary key,
  composition_key text not null check (composition_key ~ '^(preset|duo|saved):[A-Za-z0-9_-]{1,64}$'),
  user_id uuid references auth.users(id) on delete set null,
  visitor_hash text,
  created_at timestamptz not null default now()
);
create index if not exists composition_uses_key_time_idx on public.composition_uses(composition_key, created_at desc);
create index if not exists composition_uses_time_idx on public.composition_uses(created_at desc);

create table if not exists public.composition_likes (
  saved_pose_id uuid not null references public.saved_poses(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (saved_pose_id, user_id)
);

alter table public.pose_collections enable row level security;
alter table public.saved_poses enable row level security;
alter table public.composition_uses enable row level security;
alter table public.composition_likes enable row level security;

create policy pose_collections_own on public.pose_collections for all using (auth.uid() = owner) with check (auth.uid() = owner);
create policy saved_poses_own on public.saved_poses for all using (auth.uid() = owner) with check (auth.uid() = owner);
create policy saved_poses_public_read on public.saved_poses for select using (deleted_at is null and visibility <> 'private');
create policy composition_likes_own on public.composition_likes for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
revoke all on public.composition_uses from public, anon, authenticated;
grant all on public.composition_uses to service_role;

-- A picture shown with a public pose must be the owner's own generation.
create or replace function public.saved_pose_result_is_own() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.result_generation_id is not null and not exists (
    select 1 from public.generations g where g.id = new.result_generation_id and g.owner = new.owner and g.status = 'done'
  ) then raise exception 'RESULT_NOT_OWNED'; end if;
  return new;
end $$;
create trigger saved_poses_result_check before insert or update on public.saved_poses
  for each row execute function public.saved_pose_result_is_own();

-- Popular compositions for one window, with the previous window's rank for ▲▼ / NEW.
create or replace function public.popular_compositions(p_window text)
returns table (composition_key text, uses bigint, rank int, previous_rank int)
language sql stable security definer set search_path = '' as $$
  with bounds as (
    select case p_window
      when 'realtime' then interval '1 hour'
      when 'today' then now() - date_trunc('day', now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul'
      else interval '7 days' end as span
  ),
  cur as (
    select u.composition_key, count(*) as uses, rank() over (order by count(*) desc)::int as rank
    from public.composition_uses u, bounds b where u.created_at > now() - b.span group by u.composition_key
  ),
  prev as (
    select u.composition_key, rank() over (order by count(*) desc)::int as rank
    from public.composition_uses u, bounds b
    where u.created_at > now() - 2 * b.span and u.created_at <= now() - b.span group by u.composition_key
  )
  select c.composition_key, c.uses, c.rank, p.rank from cur c left join prev p using (composition_key)
  where c.rank <= 10 order by c.rank;
$$;

-- Public feed: popular = 7-day uses x 3 + likes, rising = 24-hour uses, latest = newest.
create or replace function public.feed_saved_poses(p_sort text, p_limit int default 30, p_before timestamptz default null)
returns table (id uuid, owner uuid, name text, scope text, data jsonb, tags text[], thumb_path text, visibility text,
  result_generation_id uuid, created_at timestamptz, uses_7d bigint, likes bigint, score bigint)
language sql stable security definer set search_path = '' as $$
  select s.id, s.owner, s.name, s.scope, s.data, s.tags, s.thumb_path, s.visibility, s.result_generation_id, s.created_at,
    coalesce(u7.n, 0), coalesce(l.n, 0),
    case p_sort when 'rising' then coalesce(u1.n, 0) else coalesce(u7.n, 0) * 3 + coalesce(l.n, 0) end
  from public.saved_poses s
  left join lateral (select count(*) n from public.composition_uses u where u.composition_key = 'saved:' || s.id and u.created_at > now() - interval '7 days') u7 on true
  left join lateral (select count(*) n from public.composition_uses u where u.composition_key = 'saved:' || s.id and u.created_at > now() - interval '1 day') u1 on true
  left join lateral (select count(*) n from public.composition_likes k where k.saved_pose_id = s.id) l on true
  where s.deleted_at is null and s.visibility <> 'private' and (p_before is null or s.created_at < p_before)
  order by case when p_sort = 'latest' then 0
    when p_sort = 'rising' then coalesce(u1.n, 0)
    else coalesce(u7.n, 0) * 3 + coalesce(l.n, 0) end desc, s.created_at desc
  limit least(greatest(p_limit, 1), 60);
$$;

revoke all on function public.popular_compositions(text) from public, anon, authenticated;
revoke all on function public.feed_saved_poses(text, int, timestamptz) from public, anon, authenticated;
grant execute on function public.popular_compositions(text) to service_role;
grant execute on function public.feed_saved_poses(text, int, timestamptz) to service_role;

-- Storage: private bucket for pose thumbnails, <owner>/<saved_pose_id>.webp.
insert into storage.buckets (id, name, public) values ('pose-thumbs', 'pose-thumbs', false) on conflict (id) do nothing;
create policy pose_thumbs_own_write on storage.objects for insert to authenticated
  with check (bucket_id = 'pose-thumbs' and (storage.foldername(name))[1] = auth.uid()::text);
create policy pose_thumbs_own_read on storage.objects for select to authenticated
  using (bucket_id = 'pose-thumbs' and (storage.foldername(name))[1] = auth.uid()::text);
