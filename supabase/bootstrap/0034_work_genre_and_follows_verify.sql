-- Run after 0034. All fixtures roll back. Prints VERIFY_OK. Does not depend on existing data.
begin;

do $$
declare
  author uuid := gen_random_uuid(); fan uuid := gen_random_uuid(); other uuid := gen_random_uuid();
  hero uuid := gen_random_uuid(); fan_hero uuid := gen_random_uuid(); other_hero uuid := gen_random_uuid();
  liked uuid := gen_random_uuid(); fresh uuid := gen_random_uuid(); hidden uuid := gen_random_uuid();
  made uuid; i integer; ok boolean; ids uuid[]; followers bigint; fn text;
begin
  foreach fn in array array['public.record_generation_follow(uuid,uuid,text,uuid,text,boolean,boolean)', 'public.feed_items_v2(text,text,text,integer,integer,timestamptz)'] loop
    if has_function_privilege('anon', fn, 'execute') or has_function_privilege('authenticated', fn, 'execute')
      or not has_function_privilege('service_role', fn, 'execute') then raise exception 'privileges incorrect: %', fn; end if;
  end loop;
  if has_table_privilege('authenticated', 'public.generation_follows', 'select, insert, update, delete')
    or has_table_privilege('service_role', 'public.generation_follows', 'insert, update, delete')
    or not (select relrowsecurity from pg_class where oid = 'public.generation_follows'::regclass) then raise exception 'table privileges incorrect'; end if;

  insert into auth.users(id) values (author), (fan), (other);
  insert into public.characters(id, owner, name, ref_path) values
    (hero, author, 'hero', 'verify/a.png'), (fan_hero, fan, 'fan', 'verify/b.png'), (other_hero, other, 'other', 'verify/c.png');
  foreach made in array array[liked, fresh, hidden] loop
    insert into public.generations(id, owner, character_id, provider, status, kind, pose, visibility) values (made, author, hero, 'openai', 'failed', 'pose', '{}', 'private');
    update public.generations set status = 'done', result_path = 'verify/' || made || '.png', model = 'm' where id = made;
  end loop;
  update public.generations set genre = 'fantasy', visibility = 'with_image' where id = liked;
  update public.generations set genre = 'romance', visibility = 'composition' where id = fresh;
  update public.generations set published_at = now() + interval '1 year' where id = fresh;
  update public.generations set published_at = now() + interval '11 months' where id = liked;

  -- A fan twice, another person once, the author on their own work, an unfinished one, a private source.
  for i in 1..5 loop
    made := gen_random_uuid();
    insert into public.generations(id, owner, character_id, provider, status, kind, pose, visibility)
    values (made, case i when 3 then other when 4 then author when 5 then other else fan end,
      case i when 3 then other_hero when 4 then hero when 5 then other_hero else fan_hero end, 'openai', 'failed', 'pose', '{}', 'private');
    ok := public.record_generation_follow(case i when 3 then other when 4 then author when 5 then other else fan end, made, 'result',
      case i when 5 then fresh else liked end, 'full', true, false);
    if ok is distinct from (i <> 4) then raise exception 'follow % recorded: %', i, ok; end if;
    if i <> 5 then update public.generations set status = 'done', result_path = 'verify/' || made || '.png', model = 'm' where id = made; end if;
  end loop;
  if public.record_generation_follow(fan, made, 'result', liked, 'full', true, false) then raise exception 'someone else''s picture recorded'; end if;
  if public.record_generation_follow(other, made, 'result', hidden, 'full', true, false) then raise exception 'private source recorded'; end if;

  select array_agg(f.id order by n), max(f.uses_7d) filter (where f.id = liked) into ids, followers
  from (select *, row_number() over () n from public.feed_items_v2('popular', 'week', null, 60, 0, null)) f where f.owner = author;
  if ids <> array[liked, fresh] or followers <> 2 then raise exception 'popular incorrect: % %', ids, followers; end if;
  select array_agg(f.id order by n) into ids from (select *, row_number() over () n from public.feed_items_v2('latest', 'all', null, 60, 0, null)) f where f.owner = author;
  if ids <> array[fresh, liked] then raise exception 'latest incorrect: %', ids; end if;
  select array_agg(f.id) into ids from public.feed_items_v2('latest', 'all', 'fantasy', 60, 0, null) f where f.owner = author;
  if ids <> array[liked] then raise exception 'genre incorrect: %', ids; end if;
  update public.generation_follows set created_at = now() - interval '20 days' where source_id = liked;
  select f.uses_7d into followers from public.feed_items_v2('popular', 'week', 'fantasy', 60, 0, null) f where f.id = liked;
  if followers <> 0 then raise exception 'week counted an older follow'; end if;
  select f.uses_7d into followers from public.feed_items_v2('popular', 'month', 'fantasy', 60, 0, null) f where f.id = liked;
  if followers <> 2 then raise exception 'month missed a follow'; end if;
  raise notice 'VERIFY_OK';
end $$;
select 'VERIFY_OK' as result;

rollback;
