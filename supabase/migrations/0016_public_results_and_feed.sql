-- Public generation results in the home feed, the feed detail window and pose descriptions (2026-11-27).
-- See docs/rebuild/request-2026-11-26-decisions.md. Additive only: the deployed app keeps using
-- feed_saved_poses(text,int,timestamptz) and popular_compositions(text) until it is redeployed.

-- 1. Author's description on a saved pose, shown in the 원작자 정보 window.
alter table public.saved_poses add column if not exists description text
  check (description is null or char_length(description) <= 300);

-- 2. Visibility of a finished generation, chosen in 내 작품 (default 나만 보기).
--    composition = 구도만 공개 (picture and settings, extra instruction hidden),
--    with_image  = 결과 그림과 함께 공개 (extra instruction shown too).
alter table public.generations add column if not exists visibility text not null default 'private'
  check (visibility in ('private', 'composition', 'with_image'));
alter table public.generations add column if not exists published_at timestamptz;
create index if not exists generations_public_idx on public.generations(published_at desc)
  where visibility <> 'private';

create or replace function public.generation_visibility_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.visibility is distinct from old.visibility then
    if new.visibility <> 'private' and (new.status <> 'done' or new.result_path is null) then
      raise exception 'RESULT_NOT_READY';
    end if;
    -- First publication time orders 최신; unpublishing keeps it for a later re-publish.
    if new.visibility <> 'private' and old.published_at is null then new.published_at := now(); end if;
  end if;
  return new;
end $$;
drop trigger if exists generations_visibility_guard on public.generations;
create trigger generations_visibility_guard before update of visibility on public.generations
  for each row execute function public.generation_visibility_guard();

-- 3. Likes on public results (saved poses keep composition_likes).
create table if not exists public.generation_likes (
  generation_id uuid not null references public.generations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (generation_id, user_id)
);
alter table public.generation_likes enable row level security;
drop policy if exists generation_likes_own on public.generation_likes;
create policy generation_likes_own on public.generation_likes for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 4. "이 구도로 만들기" from a public result counts under result:<generation id>.
alter table public.composition_uses drop constraint if exists composition_uses_composition_key_check;
alter table public.composition_uses add constraint composition_uses_composition_key_check
  check (composition_key ~ '^(preset|duo|saved|result):[A-Za-z0-9_-]{1,64}$');

-- 5. One feed: public saved poses and public results in one ranking.
--    popular = 7-day uses x 3 + likes, rising = 24-hour uses, latest = newest.
--    A result already shown through a public saved pose ("결과 그림과 함께 공개") is not listed twice.
create or replace function public.feed_items(p_sort text, p_limit int default 30, p_before timestamptz default null)
returns table (kind text, id uuid, owner uuid, name text, scope text, data jsonb, tags text[], description text,
  thumb_path text, visibility text, result_generation_id uuid, result_path text, created_at timestamptz,
  uses_7d bigint, likes bigint, score bigint)
language sql stable security definer set search_path = '' as $$
  with items as (
    select 'pose'::text as kind, s.id, s.owner, s.name, s.scope, s.data, s.tags, s.description, s.thumb_path, s.visibility,
      s.result_generation_id, null::text as result_path, s.created_at, 'saved:' || s.id as use_key
    from public.saved_poses s
    where s.deleted_at is null and s.visibility <> 'private'
    union all
    select 'result', g.id, g.owner, null, 'scene', g.pose, '{}'::text[], null, null, g.visibility,
      g.id, g.result_path, coalesce(g.published_at, g.created_at), 'result:' || g.id
    from public.generations g
    where g.visibility <> 'private' and g.status = 'done' and g.result_path is not null
      and not exists (select 1 from public.saved_poses s where s.result_generation_id = g.id and s.deleted_at is null and s.visibility = 'with_image')
  )
  select i.kind, i.id, i.owner, i.name, i.scope, i.data, i.tags, i.description, i.thumb_path, i.visibility,
    i.result_generation_id, i.result_path, i.created_at, coalesce(u7.n, 0), coalesce(l.n, 0),
    case p_sort when 'rising' then coalesce(u1.n, 0) else coalesce(u7.n, 0) * 3 + coalesce(l.n, 0) end
  from items i
  left join lateral (select count(*) n from public.composition_uses u where u.composition_key = i.use_key and u.created_at > now() - interval '7 days') u7 on true
  left join lateral (select count(*) n from public.composition_uses u where u.composition_key = i.use_key and u.created_at > now() - interval '1 day') u1 on true
  left join lateral (
    select count(*) n from (
      select 1 from public.composition_likes k where i.kind = 'pose' and k.saved_pose_id = i.id
      union all
      select 1 from public.generation_likes k where i.kind = 'result' and k.generation_id = i.id
    ) x
  ) l on true
  where p_before is null or i.created_at < p_before
  order by case when p_sort = 'latest' then 0
    when p_sort = 'rising' then coalesce(u1.n, 0)
    else coalesce(u7.n, 0) * 3 + coalesce(l.n, 0) end desc, i.created_at desc
  limit least(greatest(p_limit, 1), 60);
$$;

-- 6. Popular panel ranks poses (preset/duo/saved) and results separately.
create or replace function public.popular_compositions_by_kind(p_window text, p_kind text)
returns table (composition_key text, uses bigint, rank int, previous_rank int)
language sql stable security definer set search_path = '' as $$
  with bounds as (
    select case p_window
      when 'realtime' then interval '1 hour'
      when 'today' then now() - date_trunc('day', now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul'
      else interval '7 days' end as span
  ),
  scoped as (
    select u.composition_key, u.created_at from public.composition_uses u
    where (p_kind = 'result') = (u.composition_key like 'result:%')
  ),
  cur as (
    select s.composition_key, count(*) as uses, rank() over (order by count(*) desc)::int as rank
    from scoped s, bounds b where s.created_at > now() - b.span group by s.composition_key
  ),
  prev as (
    select s.composition_key, rank() over (order by count(*) desc)::int as rank
    from scoped s, bounds b
    where s.created_at > now() - 2 * b.span and s.created_at <= now() - b.span group by s.composition_key
  )
  select c.composition_key, c.uses, c.rank, p.rank from cur c left join prev p using (composition_key)
  where c.rank <= 10 order by c.rank;
$$;

revoke all on function public.feed_items(text, int, timestamptz) from public, anon, authenticated;
revoke all on function public.popular_compositions_by_kind(text, text) from public, anon, authenticated;
revoke all on function public.generation_visibility_guard() from public, anon, authenticated;
grant execute on function public.feed_items(text, int, timestamptz) to service_role;
grant execute on function public.popular_compositions_by_kind(text, text) to service_role;
