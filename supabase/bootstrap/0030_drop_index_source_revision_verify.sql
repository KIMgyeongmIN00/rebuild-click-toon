-- Run after 0030. Read-only. Prints VERIFY_OK.
-- 0019's verify covers the behavior but reads the dropped column, so it only runs before 0030.
begin;
do $$
declare fn text := 'public.store_visual_index_result(uuid,uuid,text,uuid,text,integer,jsonb,text,extensions.vector)';
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public'
    and table_name = 'visual_index_jobs' and column_name = 'source_revision') then raise exception 'source_revision is still there'; end if;
  if exists (select 1 from pg_catalog.pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosrc ~ '\msource_revision\M')
    then raise exception 'a function still uses source_revision'; end if;
  if has_function_privilege('anon', fn, 'execute') or has_function_privilege('authenticated', fn, 'execute')
    or not has_function_privilege('service_role', fn, 'execute') then raise exception 'grants of store_visual_index_result'; end if;
  raise notice 'VERIFY_OK';
end $$;
rollback;
