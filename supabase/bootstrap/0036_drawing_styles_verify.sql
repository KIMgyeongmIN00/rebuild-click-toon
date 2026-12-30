-- Run after 0036. All fixtures roll back. Prints VERIFY_OK. Does not depend on existing data.
begin;

do $$
declare
  member uuid := gen_random_uuid(); other uuid := gen_random_uuid(); first public.drawing_styles%rowtype; i integer;
begin
  if has_function_privilege('anon', 'public.create_drawing_style(uuid,text,text[])', 'execute')
    or has_function_privilege('authenticated', 'public.create_drawing_style(uuid,text,text[])', 'execute')
    or not has_function_privilege('service_role', 'public.create_drawing_style(uuid,text,text[])', 'execute')
    or has_function_privilege('authenticated', 'public.image_owner_can_read(text,text,uuid)', 'execute')
    or not has_function_privilege('service_role', 'public.image_owner_can_read(text,text,uuid)', 'execute') then raise exception 'function privileges incorrect'; end if;
  if has_table_privilege('authenticated', 'public.drawing_styles', 'select, insert, update, delete')
    or has_table_privilege('service_role', 'public.drawing_styles', 'insert')
    or not (select relrowsecurity from pg_class where oid = 'public.drawing_styles'::regclass) then raise exception 'table privileges incorrect'; end if;

  insert into auth.users(id) values (member), (other);
  first := public.create_drawing_style(member, 'mine', array['verify-36/a.png', 'verify-36/b.png']);
  for i in 2..5 loop perform public.create_drawing_style(member, 'style ' || i, array['verify-36/' || i || '.png']); end loop;
  begin perform public.create_drawing_style(member, 'sixth', array['verify-36/6.png']); raise exception 'sixth style stored';
  exception when raise_exception then if sqlerrm <> 'DRAWING_STYLE_LIMIT' then raise; end if; end;
  begin perform public.create_drawing_style(other, 'four', array['a', 'b', 'c', 'd']); raise exception 'four pictures stored'; exception when check_violation then null; end;
  begin perform public.create_drawing_style(other, ' ', array['a']); raise exception 'blank name stored'; exception when check_violation then null; end;

  if not public.image_owner_can_read('refs', 'verify-36/a.png', member) then raise exception 'owner cannot read'; end if;
  if public.image_owner_can_read('refs', 'verify-36/a.png', other) or public.image_owner_can_read('results', 'verify-36/a.png', member) then raise exception 'picture readable by others'; end if;

  update public.drawing_styles set paths = array['verify-36/b.png', 'verify-36/c.png'] where id = first.id;
  if (select array_agg(object_path) from public.account_object_cleanup where object_path like 'verify-36/%') is distinct from array['verify-36/a.png'] then raise exception 'removed picture not queued'; end if;
  if public.image_owner_can_read('refs', 'verify-36/a.png', member) then raise exception 'removed picture readable'; end if;
  delete from auth.users where id = member;
  if exists (select 1 from public.drawing_styles where owner = member) then raise exception 'styles outlive the account'; end if;
  if (select count(*) from public.account_object_cleanup where object_path like 'verify-36/%' and bucket = 'refs' and not is_folder) <> 7 then raise exception 'account pictures not queued'; end if;
  raise notice 'VERIFY_OK';
end $$;
select 'VERIFY_OK' as result;

rollback;
