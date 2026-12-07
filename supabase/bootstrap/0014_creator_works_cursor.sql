-- One creator's public works, newest first: the same rules as feed_items (0016), for one owner.
--   * saved poses that are not deleted and not private;
--   * results that are public, finished and have a picture, unless a public saved pose
--     already shows that picture ("결과 그림과 함께 공개"), so nothing is listed twice.
create or replace function public.creator_works_page_v2(
  p_owner uuid, p_limit int default 24, p_before_at timestamptz default null, p_before_id uuid default null
)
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
  where p_before_at is null
    or i.created_at < p_before_at
    or (i.created_at = p_before_at and i.id < p_before_id)
  order by i.created_at desc, i.id desc
  limit least(greatest(coalesce(p_limit, 24), 1), 60);
$$;

revoke all on function public.creator_works_page_v2(uuid, int, timestamptz, uuid) from public, anon, authenticated;
grant execute on function public.creator_works_page_v2(uuid, int, timestamptz, uuid) to service_role;
