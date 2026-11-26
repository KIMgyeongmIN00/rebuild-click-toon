-- Run after 0005 (replaces the refill checks in 0004_verify). Everything is rolled back.
begin;
insert into auth.users(id) values ('f1000000-0000-4000-8000-000000000051');
insert into public.characters(id,owner,name,ref_path) values
  ('f2000000-0000-4000-8000-000000000051','f1000000-0000-4000-8000-000000000051','stack fixture','fixture');
do $$
declare member uuid := 'f1000000-0000-4000-8000-000000000051'; member_char uuid := 'f2000000-0000-4000-8000-000000000051';
  generation uuid; first_generation uuid; second_generation uuid; rejected text; i integer; status jsonb;
begin
  if has_function_privilege('authenticated','public.free_credits_in_use(uuid)','execute')
     or has_function_privilege('service_role','public.charge_generation_credit(uuid,uuid,text)','execute') then raise exception 'privilege violation'; end if;

  status := public.credit_status(member);
  if (status->>'free')::int <> 10 or status->>'freeRefillAt' is not null then raise exception 'initial %', status; end if;

  -- Ten generations use the ten free credits; the eleventh is rejected.
  for i in 1..10 loop
    generation := public.enqueue_metered_generation(member_char,'google','{}',null,null,'stack-' || i,member,'pose',array[member_char],null,false);
    if i = 1 then first_generation := generation; elsif i = 2 then second_generation := generation; end if;
    update public.generations set status = 'done' where id = generation;
    update public.generation_policy_events set created_at = now() - interval '2 hours' where owner = member;
  end loop;
  status := public.credit_status(member);
  if (status->>'free')::int <> 0 or status->>'freeRefillAt' is null then raise exception 'after ten %', status; end if;
  rejected := null;
  begin perform public.enqueue_metered_generation(member_char,'google','{}',null,null,'stack-11',member,'pose',array[member_char],null,false);
  exception when others then rejected := sqlerrm; end;
  if rejected is distinct from 'INSUFFICIENT_CREDITS' then raise exception 'eleventh: %', rejected; end if;

  -- 24 hours after the first use, exactly one credit is back, and the next return is the second use + 24h.
  update public.credit_ledger set created_at = now() - interval '25 hours' where reason = 'generation' and ref = first_generation::text;
  update public.credit_ledger set created_at = now() - interval '23 hours' where reason = 'generation' and ref = second_generation::text;
  status := public.credit_status(member);
  if (status->>'free')::int <> 1 then raise exception 'one back %', status; end if;
  if abs(extract(epoch from (status->>'freeRefillAt')::timestamptz - (now() + interval '1 hour'))) > 5 then raise exception 'next return %', status; end if;
  generation := public.enqueue_metered_generation(member_char,'google','{}',null,null,'stack-12',member,'pose',array[member_char],null,false);
  update public.generations set status = 'done' where id = generation;
  if (public.credit_status(member)->>'free')::int <> 0 then raise exception 'returned credit not spent'; end if;
  if (select free_balance from public.wallets where user_id = member) <> 0 then raise exception 'cache out of date'; end if;

  -- A failed job's free credit comes back once, and never beyond 10.
  perform public.credit_refund(generation);
  perform public.credit_refund(generation);
  if (public.credit_status(member)->>'free')::int <> 1 then raise exception 'refund wrong'; end if;
  update public.credit_ledger set created_at = now() - interval '30 hours' where user_id = member and reason = 'generation';
  status := public.credit_status(member);
  if (status->>'free')::int <> 10 or status->>'freeRefillAt' is not null then raise exception 'cap %', status; end if;
  if exists (select 1 from public.credit_ledger where user_id = member and reason = 'free_refill') then raise exception 'refill rows written'; end if;
  raise notice 'VERIFY_OK';
end $$;
rollback;
