-- Run after 0010. Everything is rolled back; no PayApp call is made.
begin;
insert into auth.users(id) values ('f1000000-0000-4000-8000-000000000101');
insert into public.characters(id,owner,name,ref_path) values
  ('f2000000-0000-4000-8000-000000000101','f1000000-0000-4000-8000-000000000101','price fixture','fixture');
do $$
declare member uuid := 'f1000000-0000-4000-8000-000000000101'; member_char uuid := 'f2000000-0000-4000-8000-000000000101';
  generation uuid; i integer;
begin
  -- Free plan: one free generation per run, whatever the kind.
  generation := public.enqueue_metered_generation(member_char,'google','{}',null,null,'v10-free-pose',member,'pose',array[member_char],null,false);
  update public.generations set status = 'done' where id = generation;
  if (select delta || bucket from public.credit_ledger where reason = 'generation' and ref = generation::text) <> '-1free' then raise exception 'free pose not one generation'; end if;
  update public.generation_policy_events set created_at = now() - interval '2 hours' where owner = member;
  generation := public.enqueue_metered_generation(member_char,'google','{}',null,null,'v10-free-concept',member,'concept',array[member_char],null,false);
  update public.generations set status = 'done' where id = generation;
  if (select delta || bucket from public.credit_ledger where reason = 'generation' and ref = generation::text) <> '-1free' then raise exception 'free concept not one generation'; end if;
  if (public.credit_status(member)->>'free')::int <> 8 then raise exception 'free count %', public.credit_status(member)->>'free'; end if;
  if (public.credit_status(member)->>'cost')::int <> 20 or (public.credit_status(member)->>'conceptCost')::int <> 10 then raise exception 'prices'; end if;

  -- A pass: pose costs 20 credits, concept 10, and a failed one gives the same back.
  insert into public.payment_orders(order_id, user_id, pack_id, amount, credits, status, provider) values ('pa_v10', member, 'basic', 39000, 1000, 'pending', 'payapp');
  if public.complete_payapp_order('pa_v10', '10001', 39000, 'card') <> 'paid' then raise exception 'pass'; end if;
  update public.generation_policy_events set created_at = now() - interval '2 hours' where owner = member;
  generation := public.enqueue_metered_generation(member_char,'google','{}',null,null,'v10-paid-pose',member,'pose',array[member_char],null,false);
  update public.generations set status = 'done' where id = generation;
  if (select delta || bucket from public.credit_ledger where reason = 'generation' and ref = generation::text) <> '-20paid' then raise exception 'paid pose not 20'; end if;
  generation := public.enqueue_metered_generation(member_char,'google','{}',null,null,'v10-paid-concept',member,'concept',array[member_char],null,false);
  update public.generations set status = 'done' where id = generation;
  if (select delta || bucket from public.credit_ledger where reason = 'generation' and ref = generation::text) <> '-10paid' then raise exception 'paid concept not 10'; end if;
  if (select balance from public.wallets where user_id = member) <> 970 then raise exception 'balance %', (select balance from public.wallets where user_id = member); end if;
  perform public.credit_refund(generation);
  if (select balance from public.wallets where user_id = member) <> 980 then raise exception 'refund not 10'; end if;

  -- Not enough credits for a pose: refused.
  update public.wallets set balance = 19 where user_id = member;
  update public.generation_policy_events set created_at = now() - interval '2 hours' where owner = member;
  begin
    generation := public.enqueue_metered_generation(member_char,'google','{}',null,null,'v10-short',member,'pose',array[member_char],null,false);
    raise exception 'short balance accepted';
  exception when others then
    if sqlerrm not like '%INSUFFICIENT_CREDITS%' then raise; end if;
  end;
  raise notice 'VERIFY_OK';
end $$;
rollback;
