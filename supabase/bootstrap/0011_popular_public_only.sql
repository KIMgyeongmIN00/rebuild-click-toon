-- Popular chart ranks public items by likes (2026-12-06).
-- See docs/rebuild/features/feed/2026-12-06-popular-by-likes.md
-- (and 2026-12-05-popular-chart-saved-skeleton.md for the public-only rule).
-- Requires supabase/migrations/0015 (saved_poses, composition_likes) + 0016 (generations.visibility, generation_likes).
--
-- Adds popular_by_likes(p_window, p_kind). Nothing else changes:
--   * popular_compositions_by_kind (0016, "이 구도로 만들기" counts) is kept as it is. The deployed
--     Worker still calls it, and the new API falls back to it until this file is applied.
--   * composition_uses, composition_likes and generation_likes are only read.
--
-- popular_by_likes:
--   * p_kind 'pose'   -> composition_likes on saved poses that exist (not deleted) and are public,
--                        key 'saved:<id>'. Editorial presets and duos cannot be liked, so they never rank.
--   * p_kind 'result' -> generation_likes on results that are public and finished with a picture,
--                        key 'result:<id>'.
--   * Likes are counted by when they were given: realtime = last hour, today = since midnight
--     Asia/Seoul, anything else = last 7 days. The window of the same length just before it gives
--     previous_rank (null = NEW).
--   * Ranks are dense over what is visible: ties share a place and the next place follows with no
--     gap (1, 2, 2, 3). A hidden item never holds a place, so none is left empty.
--   * At most 10 rows; ties at the cut are broken by the latest like, then by key.
--   * A like made while an item was private counts again once it is public: nothing is deleted.

create or replace function public.popular_by_likes(p_window text, p_kind text)
returns table (composition_key text, likes bigint, rank int, previous_rank int)
language sql stable security definer set search_path = '' as $$
  with bounds as (
    select case p_window
      when 'realtime' then interval '1 hour'
      when 'today' then now() - date_trunc('day', now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul'
      else interval '7 days' end as span
  ),
  liked as (
    select 'saved:' || k.saved_pose_id::text as composition_key, k.created_at
    from public.composition_likes k
    join public.saved_poses s on s.id = k.saved_pose_id
    cross join bounds b
    where p_kind = 'pose' and s.deleted_at is null and s.visibility <> 'private'
      and k.created_at > now() - 2 * b.span
    union all
    select 'result:' || k.generation_id::text, k.created_at
    from public.generation_likes k
    join public.generations g on g.id = k.generation_id
    cross join bounds b
    where p_kind = 'result' and g.visibility <> 'private' and g.status = 'done' and g.result_path is not null
      and k.created_at > now() - 2 * b.span
  ),
  cur as (
    select l.composition_key, count(*) as likes, max(l.created_at) as last_liked,
      dense_rank() over (order by count(*) desc)::int as rank
    from liked l cross join bounds b
    where l.created_at > now() - b.span group by l.composition_key
  ),
  prev as (
    select l.composition_key, dense_rank() over (order by count(*) desc)::int as rank
    from liked l cross join bounds b
    where l.created_at <= now() - b.span group by l.composition_key
  )
  select c.composition_key, c.likes, c.rank, p.rank
  from cur c left join prev p using (composition_key)
  order by c.rank, c.last_liked desc, c.composition_key
  limit 10;
$$;

revoke all on function public.popular_by_likes(text, text) from public, anon, authenticated;
grant execute on function public.popular_by_likes(text, text) to service_role;
