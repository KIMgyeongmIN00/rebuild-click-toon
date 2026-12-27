begin;
do $verify$
declare m uuid := gen_random_uuid(); s jsonb; i integer;
begin
  insert into auth.users(id) values (m);
  insert into public.user_plans(user_id, plan_id, source) values (m, 'free', 'signup') on conflict (user_id) do nothing;
  if (public.credit_status(m)->>'free')::int <> 3 or (public.public_service_policy()->>'freeGenerations')::int <> 3 then raise exception 'not 3'; end if;
  -- Five used under the old rule: none left, never negative; two older ones back leave none, three back leave one.
  for i in 1..5 loop
    insert into public.credit_ledger(user_id, delta, reason, ref, bucket, created_at)
      values (m, -1, 'generation', gen_random_uuid()::text, 'free', now() - make_interval(hours => i));
  end loop;
  s := public.credit_status(m);
  if (s->>'free')::int <> 0 or s->>'freeRefillAt' is null then raise exception 'five used %', s; end if;
  update public.credit_ledger set created_at = now() - interval '2 days' where user_id = m and created_at <= now() - interval '3 hours';
  if (public.credit_status(m)->>'free')::int <> 1 then raise exception 'after three returned'; end if;
  raise notice 'VERIFY_OK';
end $verify$;
rollback;
