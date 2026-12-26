-- Run after 0029. All fixtures roll back. Prints VERIFY_OK.
begin;
insert into auth.users(id) values ('f1000000-0000-4000-8000-000000000129');
insert into public.characters(id,owner,name,ref_path) values
  ('f2000000-0000-4000-8000-000000000129','f1000000-0000-4000-8000-000000000129','unused fixture','fixture');
do $$
declare member uuid := 'f1000000-0000-4000-8000-000000000129'; member_char uuid := 'f2000000-0000-4000-8000-000000000129';
  generation uuid; retry uuid; name text; fn text;
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and (table_name, column_name) in
    (('wallets','free_balance'), ('wallets','free_refilled_at'), ('job_outbox','payload'), ('job_delivery_failures','dlq_id')))
    then raise exception 'a dropped column is still there'; end if;
  if to_regprocedure('public.creator_works(uuid,int,timestamptz)') is not null then raise exception 'creator_works is still there'; end if;
  select p.proname into name from pg_catalog.pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
    and p.prosrc ~ '\m(free_balance|free_refilled_at|dlq_id|creator_works)\M' limit 1;
  if name is not null then raise exception '% still uses a dropped name', name; end if;
  foreach fn in array array[
    'public.enqueue_metered_generation(uuid,text,jsonb,text,text,text,uuid,text,uuid[],jsonb,boolean)',
    'public.enqueue_quality_retry(uuid,uuid,text)', 'public.record_generation_delivery_failure(text,text)'
  ] loop
    if has_function_privilege('anon', fn, 'execute') or has_function_privilege('authenticated', fn, 'execute')
      or not has_function_privilege('service_role', fn, 'execute') then raise exception 'grants of %', fn; end if;
  end loop;

  -- A free generation takes one use, a refund gives it back once.
  generation := public.enqueue_metered_generation(member_char,'google','{}',null,null,'v29-free',member,'pose',array[member_char],null,false);
  if (select count(*) from public.job_outbox where generation_id = generation) <> 1 then raise exception 'no outbox row'; end if;
  if (public.credit_status(member)->>'free')::int <> 9 then raise exception 'free use not counted'; end if;
  perform public.credit_refund(generation);
  perform public.credit_refund(generation);
  if (public.credit_status(member)->>'free')::int <> 10 then raise exception 'free refund wrong'; end if;
  if (select balance from public.wallets where user_id = member) <> 0 then raise exception 'free refund changed paid credits'; end if;

  -- A retry is free and gets its own outbox row.
  update public.generations set status = 'done' where id = generation;
  retry := public.enqueue_quality_retry(member, generation, 'v29-retry');
  if (select count(*) from public.job_outbox where generation_id = retry) <> 1 then raise exception 'no retry outbox row'; end if;

  -- A delivery failure is still counted, with or without the queue's second id.
  if public.record_generation_delivery_failure('v29-message', 'v29-dlq') <> 'unknown'
    or public.record_generation_delivery_failure('v29-message') <> 'duplicate' then raise exception 'delivery failure'; end if;
  raise notice 'VERIFY_OK';
end $$;
rollback;
