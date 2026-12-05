-- Run after 0011. Everything is rolled back.
-- Fixture counts (20-65 likes per item) sit above any real traffic, so the assertions do not
-- depend on existing rows; ranks are also checked over the whole answer. now() is fixed for the
-- whole transaction, so the window edges below are exact.
begin;
do $$
declare
  pool uuid[];
  member uuid := 'f1000000-0000-4000-8000-000000000111';
  ch uuid := 'f1000000-0000-4000-8000-000000000112';
  a uuid := 'f1000000-0000-4000-8000-000000000121';      -- 40 likes 5 minutes ago
  b uuid := 'f1000000-0000-4000-8000-000000000122';      -- 30 now + 35 in the previous hour
  c uuid := 'f1000000-0000-4000-8000-000000000123';      -- 30 now (ties with b)
  d uuid := 'f1000000-0000-4000-8000-000000000124';      -- 20 now
  e uuid := 'f1000000-0000-4000-8000-000000000125';      -- 45, 61 minutes ago (previous hour only)
  f uuid := 'f1000000-0000-4000-8000-000000000126';      -- 25 exactly one hour ago (edge: previous)
  g uuid := 'f1000000-0000-4000-8000-000000000127';      -- 50, 3 hours before Seoul midnight
  hidden uuid := 'f1000000-0000-4000-8000-000000000128'; -- 60 now, private
  gone uuid := 'f1000000-0000-4000-8000-000000000129';   -- 60 now, deleted
  result_shown uuid := 'f1000000-0000-4000-8000-000000000131';
  result_hidden uuid := 'f1000000-0000-4000-8000-000000000132';
  seoul_midnight timestamptz := date_trunc('day', now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul';
  r record;
begin
  insert into auth.users(id) values (member);
  with made as (insert into auth.users(id) select gen_random_uuid() from generate_series(1, 70) returning id)
  select array_agg(id) into pool from made;

  insert into public.characters(id, owner, name, ref_path) values (ch, member, 'verify', 'verify/ref.png');
  insert into public.saved_poses(id, owner, name, scope, data, visibility)
    select id, member, 'verify', 'figure', '{}', 'composition' from unnest(array[a, b, c, d, e, f, g]) id;
  insert into public.saved_poses(id, owner, name, scope, data, visibility) values (hidden, member, 'hidden', 'figure', '{}', 'private');
  insert into public.saved_poses(id, owner, name, scope, data, visibility, deleted_at) values (gone, member, 'gone', 'figure', '{}', 'composition', now());
  insert into public.generations(id, character_id, owner, provider, pose, status, result_path, visibility) values
    (result_shown, ch, member, 'openai', '{}', 'done', 'verify/a.png', 'with_image'),
    (result_hidden, ch, member, 'openai', '{}', 'done', 'verify/b.png', 'private');

  insert into public.composition_likes(saved_pose_id, user_id, created_at)
    select a, pool[i], now() - interval '5 minutes' from generate_series(1, 40) i
    union all select b, pool[i], now() - interval '5 minutes' from generate_series(1, 30) i
    union all select b, pool[i], now() - interval '90 minutes' from generate_series(31, 65) i
    union all select c, pool[i], now() - interval '5 minutes' from generate_series(1, 30) i
    union all select d, pool[i], now() - interval '5 minutes' from generate_series(1, 20) i
    union all select e, pool[i], now() - interval '61 minutes' from generate_series(1, 45) i
    union all select f, pool[i], now() - interval '1 hour' from generate_series(1, 25) i
    union all select g, pool[i], seoul_midnight - interval '3 hours' from generate_series(1, 50) i
    union all select hidden, pool[i], now() - interval '5 minutes' from generate_series(1, 60) i
    union all select gone, pool[i], now() - interval '5 minutes' from generate_series(1, 60) i;
  insert into public.generation_likes(generation_id, user_id, created_at)
    select result_shown, pool[i], now() - interval '5 minutes' from generate_series(1, 20) i
    union all select result_hidden, pool[i], now() - interval '5 minutes' from generate_series(1, 60) i;

  create temp table realtime_pose on commit drop as select * from public.popular_by_likes('realtime', 'pose');

  -- Private and deleted poses are not counted.
  if exists (select 1 from realtime_pose where composition_key in ('saved:' || hidden, 'saved:' || gone)) then
    raise exception 'hidden saved pose counted';
  end if;
  -- Window edges: a like exactly one hour ago, or 61 minutes ago, is the previous hour.
  if exists (select 1 from realtime_pose where composition_key in ('saved:' || e, 'saved:' || f, 'saved:' || g)) then
    raise exception 'like outside the hour counted';
  end if;
  -- Dense ranks, counts and previous ranks: a 1 NEW, b and c tie at 2, d is 3 (not 4).
  if (select array_agg(row(composition_key, likes, rank, previous_rank)::text order by composition_key)
      from realtime_pose where composition_key in ('saved:' || a, 'saved:' || b, 'saved:' || c, 'saved:' || d))
    is distinct from array[
      row('saved:' || a, 40::bigint, 1, null::int)::text,
      row('saved:' || b, 30::bigint, 2, 2)::text,          -- previous hour: e 45 (1), b 35 (2), f 25 (3)
      row('saved:' || c, 30::bigint, 2, null::int)::text,
      row('saved:' || d, 20::bigint, 3, null::int)::text] then
    raise exception 'realtime ranks wrong: %', (select array_agg(row(composition_key, likes, rank, previous_rank)::text) from realtime_pose);
  end if;
  -- Every rank is 1 + the number of distinct higher counts, and at most 10 rows.
  for r in select p.composition_key, p.rank,
      (select count(distinct o.likes) from realtime_pose o where o.likes > p.likes) as above
    from realtime_pose p loop
    if r.rank <> r.above + 1 then raise exception 'rank gap at %', r.composition_key; end if;
  end loop;
  if (select count(*) from realtime_pose) > 10 then raise exception 'more than 10 rows'; end if;

  -- today starts at Seoul midnight; the week holds everything above.
  if exists (select 1 from public.popular_by_likes('today', 'pose') where composition_key = 'saved:' || g) then
    raise exception 'like before Seoul midnight counted today';
  end if;
  if (select likes from public.popular_by_likes('week', 'pose') where composition_key = 'saved:' || b) <> 65
    or (select rank from public.popular_by_likes('week', 'pose') where composition_key = 'saved:' || b) <> 1
    or (select rank from public.popular_by_likes('week', 'pose') where composition_key = 'saved:' || g) <> 2 then
    raise exception 'week ranks wrong';
  end if;

  -- Results: only public ones, under result:<id>; poses and results never mix.
  if exists (select 1 from public.popular_by_likes('realtime', 'result') where composition_key = 'result:' || result_hidden) then
    raise exception 'private result counted';
  end if;
  if (select likes from public.popular_by_likes('realtime', 'result') where composition_key = 'result:' || result_shown) <> 20 then
    raise exception 'public result not counted';
  end if;
  if exists (select 1 from public.popular_by_likes('realtime', 'result') where composition_key not like 'result:%')
    or exists (select 1 from realtime_pose where composition_key not like 'saved:%') then
    raise exception 'kinds mixed';
  end if;

  -- Likes are kept: making the pose public again brings it back at its full count.
  update public.saved_poses set visibility = 'composition' where id = hidden;
  if (select likes from public.popular_by_likes('realtime', 'pose') where composition_key = 'saved:' || hidden) <> 60 then
    raise exception 'likes lost while private';
  end if;

  if has_function_privilege('anon', 'public.popular_by_likes(text, text)', 'execute')
    or has_function_privilege('authenticated', 'public.popular_by_likes(text, text)', 'execute')
    or not has_function_privilege('service_role', 'public.popular_by_likes(text, text)', 'execute') then
    raise exception 'grants wrong';
  end if;
  -- The old ranking stays for the deployed Worker.
  if to_regprocedure('public.popular_compositions_by_kind(text, text)') is null then
    raise exception 'popular_compositions_by_kind missing';
  end if;
  raise notice 'VERIFY_OK';
end $$;
rollback;
