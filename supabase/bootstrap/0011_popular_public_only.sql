-- Popular chart counts only what the public can see (2026-12-05).
-- See docs/rebuild/features/feed/2026-12-05-popular-chart-saved-skeleton.md.
-- Requires supabase/migrations/0015 + 0016 (saved_poses, generations.visibility).
--   * saved:<id> counts only while the saved pose exists (not deleted) and is public.
--   * result:<id> counts only while the result is public and finished with a picture.
--   * Ranks are computed after that filter, so no place is left empty by a hidden item
--     (ties still share a rank, as rank() does).
-- Same name, arguments and return columns as 0016, so /api/compositions/popular is unchanged.
-- Nothing is deleted: hidden uses stay in composition_uses and count again if made public.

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
    select u.composition_key, u.created_at from public.composition_uses u, bounds b
    where (p_kind = 'result') = (u.composition_key like 'result:%')
      and u.created_at > now() - 2 * b.span
  ),
  keyed as (
    select k.composition_key, split_part(k.composition_key, ':', 1) as prefix,
      case when split_part(k.composition_key, ':', 2) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        then split_part(k.composition_key, ':', 2)::uuid end as ref
    from (select distinct composition_key from scoped) k
  ),
  visible as (
    select k.composition_key from keyed k
    where case k.prefix
      when 'saved' then exists (
        select 1 from public.saved_poses s
        where s.id = k.ref and s.deleted_at is null and s.visibility <> 'private')
      when 'result' then exists (
        select 1 from public.generations g
        where g.id = k.ref and g.visibility <> 'private' and g.status = 'done' and g.result_path is not null)
      else true end
  ),
  cur as (
    select s.composition_key, count(*) as uses, rank() over (order by count(*) desc)::int as rank
    from scoped s join visible v using (composition_key), bounds b
    where s.created_at > now() - b.span group by s.composition_key
  ),
  prev as (
    select s.composition_key, rank() over (order by count(*) desc)::int as rank
    from scoped s join visible v using (composition_key), bounds b
    where s.created_at <= now() - b.span group by s.composition_key
  )
  select c.composition_key, c.uses, c.rank, p.rank from cur c left join prev p using (composition_key)
  where c.rank <= 10 order by c.rank;
$$;

revoke all on function public.popular_compositions_by_kind(text, text) from public, anon, authenticated;
grant execute on function public.popular_compositions_by_kind(text, text) to service_role;
