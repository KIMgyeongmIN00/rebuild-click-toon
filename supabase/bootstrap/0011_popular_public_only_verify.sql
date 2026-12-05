-- Run after 0011. Everything is rolled back.
-- Fixture counts (700-1000 uses in the last hour) sit above any real traffic, so the
-- assertions do not depend on existing rows; ranks are also checked over the whole answer.
begin;
insert into auth.users(id) values ('f1000000-0000-4000-8000-000000000111');
do $$
declare
  member uuid := 'f1000000-0000-4000-8000-000000000111';
  ch uuid := 'f1000000-0000-4000-8000-000000000112';
  shown uuid := 'f1000000-0000-4000-8000-000000000113';
  hidden uuid := 'f1000000-0000-4000-8000-000000000114';
  gone uuid := 'f1000000-0000-4000-8000-000000000115';
  result_shown uuid := 'f1000000-0000-4000-8000-000000000116';
  result_hidden uuid := 'f1000000-0000-4000-8000-000000000117';
  r record;
begin
  insert into public.characters(id, owner, name, ref_path) values (ch, member, 'verify', 'verify/ref.png');
  insert into public.saved_poses(id, owner, name, scope, data, visibility) values
    (shown, member, 'shown', 'figure', '{}', 'composition'),
    (hidden, member, 'hidden', 'figure', '{}', 'private');
  insert into public.saved_poses(id, owner, name, scope, data, visibility, deleted_at) values
    (gone, member, 'gone', 'figure', '{}', 'composition', now());
  insert into public.generations(id, character_id, owner, provider, pose, status, result_path, visibility) values
    (result_shown, ch, member, 'openai', '{}', 'done', 'verify/a.png', 'with_image'),
    (result_hidden, ch, member, 'openai', '{}', 'done', 'verify/b.png', 'private');

  insert into public.composition_uses(composition_key, created_at)
    select 'saved:' || hidden, now() - interval '5 minutes' from generate_series(1, 1000)
    union all select 'saved:not-a-uuid', now() - interval '5 minutes' from generate_series(1, 950)
    union all select 'saved:' || gone, now() - interval '5 minutes' from generate_series(1, 900)
    union all select 'saved:' || shown, now() - interval '5 minutes' from generate_series(1, 800)
    union all select 'preset:verify0011', now() - interval '5 minutes' from generate_series(1, 700)
    union all select 'result:' || result_hidden, now() - interval '5 minutes' from generate_series(1, 1000)
    union all select 'result:' || result_shown, now() - interval '5 minutes' from generate_series(1, 800);

  -- Poses: private, deleted and unknown saved poses are not counted; the rest have no gaps.
  if exists (select 1 from public.popular_compositions_by_kind('realtime', 'pose')
    where composition_key in ('saved:' || hidden, 'saved:' || gone, 'saved:not-a-uuid')) then
    raise exception 'hidden saved pose counted';
  end if;
  if (select rank from public.popular_compositions_by_kind('realtime', 'pose') where composition_key = 'saved:' || shown) <> 1 then
    raise exception 'public saved pose not first';
  end if;
  if (select rank from public.popular_compositions_by_kind('realtime', 'pose') where composition_key = 'preset:verify0011') <> 2 then
    raise exception 'preset not second';
  end if;
  for r in select p.composition_key, p.uses, p.rank,
      (select count(*) from public.popular_compositions_by_kind('realtime', 'pose') o where o.uses > p.uses) as above
    from public.popular_compositions_by_kind('realtime', 'pose') p loop
    if r.rank <> r.above + 1 then raise exception 'rank gap at %', r.composition_key; end if;
  end loop;

  -- Results: a private result is not counted.
  if exists (select 1 from public.popular_compositions_by_kind('realtime', 'result') where composition_key = 'result:' || result_hidden) then
    raise exception 'private result counted';
  end if;
  if (select rank from public.popular_compositions_by_kind('realtime', 'result') where composition_key = 'result:' || result_shown) <> 1 then
    raise exception 'public result not first';
  end if;

  -- Uses are kept: making the pose public again brings it back at its full count.
  update public.saved_poses set visibility = 'composition' where id = hidden;
  if (select uses from public.popular_compositions_by_kind('realtime', 'pose') where composition_key = 'saved:' || hidden) <> 1000 then
    raise exception 'uses lost while private';
  end if;

  if has_function_privilege('anon', 'public.popular_compositions_by_kind(text, text)', 'execute') then
    raise exception 'anon can rank';
  end if;
  raise notice 'VERIFY_OK';
end $$;
rollback;
