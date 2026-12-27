-- Rolls back. Checks that applying 0031 keeps today's rules and that one update moves both
-- the enforcement and the values the screens read.
begin;
do $verify$
declare
  m uuid := gen_random_uuid(); ch uuid; g uuid; r uuid; s jsonb; h jsonb; i integer; v_before text; v_failed boolean; v_window timestamptz;
begin
  if (select count(*) from public.service_policy) <> 1 then raise exception 'one policy row expected'; end if;
  if has_table_privilege('service_role', 'public.service_policy', 'update')
    or has_table_privilege('service_role', 'public.service_policy', 'delete')
    or has_table_privilege('authenticated', 'public.service_policy', 'select')
    or has_table_privilege('anon', 'public.service_policy', 'select') then raise exception 'policy table is too open'; end if;
  if has_function_privilege('authenticated', 'public.public_service_policy()', 'execute')
    or has_function_privilege('authenticated', 'public.generation_credit_cost(text)', 'execute')
    or has_function_privilege('authenticated', 'public.reserve_reference_pose_analysis(uuid)', 'execute')
    or has_function_privilege('authenticated', 'public.credit_status(uuid)', 'execute')
    or has_function_privilege('authenticated', 'public.reserve_character_registration(uuid)', 'execute')
    or has_function_privilege('authenticated', 'public.admin_service_policy()', 'execute')
    or has_function_privilege('authenticated', 'public.change_service_policy(uuid,text,integer,integer)', 'execute') then raise exception 'function is too open'; end if;

  -- Known starting point, whatever is live now.
  update public.service_policy set pose_credit_cost = 20, concept_credit_cost = 10, free_return_hours = 24,
    generation_hourly_limit = 3, photo_hourly_limit = 3, quality_retry_limit = 2;
  update public.plans set daily_free_credits = 10 where id = 'free';
  insert into auth.users(id) values (m);
  insert into public.wallets(user_id) values (m) on conflict (user_id) do nothing;
  insert into public.user_plans(user_id, plan_id, source) values (m, 'free', 'signup') on conflict (user_id) do nothing;
  insert into public.characters(owner, name, ref_path) values (m, 'verify', 'verify/ref.png') returning id into ch;

  -- Generations: 3 pass, the 4th stops; raising the limit to 4 lets it through.
  for i in 1..3 loop
    g := public.enqueue_metered_generation(ch, 'openai', '{}', null, null, 'verify-' || i || m, m, 'pose');
    update public.generations set status = 'done' where id = g;
  end loop;
  v_failed := false;
  begin perform public.enqueue_metered_generation(ch, 'openai', '{}', null, null, 'verify-4' || m, m, 'pose');
  exception when others then if sqlerrm <> 'HOURLY_GENERATION_LIMIT' then raise; end if; v_failed := true; end;
  if not v_failed then raise exception 'the 4th generation passed a limit of 3'; end if;
  update public.service_policy set generation_hourly_limit = 4;
  g := public.enqueue_metered_generation(ch, 'openai', '{}', null, null, 'verify-4' || m, m, 'pose');
  update public.generations set status = 'done' where id = g;
  h := public.hourly_usage_status(m);
  if (h->'generation'->>'limit')::int <> 4 or (h->'generation'->>'used')::int <> 4 or (h->'reference'->>'limit')::int <> 3 then raise exception 'hourly status %', h; end if;

  -- Remakes: 0 stops, 1 allows exactly one.
  update public.service_policy set quality_retry_limit = 0;
  v_failed := false;
  begin perform public.enqueue_quality_retry(m, g, 'retry-0' || m);
  exception when others then if sqlerrm <> 'RETRY_LIMIT_REACHED' then raise; end if; v_failed := true; end;
  if not v_failed then raise exception 'remake passed a limit of 0'; end if;
  update public.service_policy set quality_retry_limit = 1;
  r := public.enqueue_quality_retry(m, g, 'retry-1' || m);
  update public.generations set status = 'done' where id = r;
  v_failed := false;
  begin perform public.enqueue_quality_retry(m, g, 'retry-2' || m);
  exception when others then if sqlerrm <> 'RETRY_LIMIT_REACHED' then raise; end if; v_failed := true; end;
  if not v_failed then raise exception 'second remake passed a limit of 1'; end if;

  -- Photo analyses keep their own counter.
  update public.service_policy set photo_hourly_limit = 1;
  perform public.reserve_reference_pose_analysis(m);
  v_failed := false;
  begin perform public.reserve_reference_pose_analysis(m);
  exception when others then if sqlerrm <> 'HOURLY_REFERENCE_LIMIT' then raise; end if; v_failed := true; end;
  if not v_failed then raise exception 'the 2nd photo passed a limit of 1'; end if;

  -- Free generations: used 5 hours ago is still out at 24 hours and back at 4.
  s := public.credit_status(m);
  if (s->>'free')::int <> 6 or (s->>'freeReturnHours')::int <> 24 then raise exception 'free before %', s; end if;
  update public.credit_ledger set created_at = now() - interval '5 hours' where user_id = m;
  if (public.credit_status(m)->>'free')::int <> 6 then raise exception 'returned too early'; end if;
  update public.service_policy set free_return_hours = 4;
  s := public.credit_status(m);
  if (s->>'free')::int <> 10 or s->>'freeRefillAt' is not null or (s->>'freeReturnHours')::int <> 4 then raise exception 'not returned %', s; end if;
  if public.public_service_policy() <> '{"freeGenerations":10,"freeReturnHours":4}'::jsonb then raise exception 'public policy %', public.public_service_policy(); end if;

  -- Credits: what is charged is what the screens show, a changed price ends an open quote,
  -- and a refund returns the amount taken before the change.
  select offer->>'version' into v_before from jsonb_array_elements(public.payapp_catalog()->'plans') offer where offer->>'id' = 'basic';
  update public.service_policy set pose_credit_cost = 25, concept_credit_cost = 12, generation_hourly_limit = 1000;
  s := public.payapp_catalog();
  if (s->>'cost')::int <> 25 or (s->>'conceptCost')::int <> 12 or public.generation_credit_cost() <> 25 then raise exception 'catalog %', s; end if;
  v_failed := false;
  begin perform public.create_payapp_order(m, 'pa_' || repeat('a', 32), 'basic', v_before);
  exception when others then if sqlerrm <> 'PLAN_CHANGED' then raise; end if; v_failed := true; end;
  if not v_failed then raise exception 'an old quote was accepted'; end if;
  update public.plans set daily_free_credits = 0 where id = 'free';
  insert into public.payment_orders(order_id, user_id, pack_id, amount, credits, status, provider)
    select 'verify_' || m, m, id, price_krw, monthly_credits, 'paid', 'payapp' from public.plans where id = 'basic';
  perform public.activate_paid_plan(m, 'verify_' || m);
  update public.wallets set balance = 40 where user_id = m;
  g := public.enqueue_metered_generation(ch, 'openai', '{}', null, null, 'verify-paid' || m, m, 'pose');
  if (select balance from public.wallets where user_id = m) <> 15 then raise exception 'charged the wrong amount'; end if;
  update public.service_policy set pose_credit_cost = 5;
  perform public.credit_refund(g);
  if (select balance from public.wallets where user_id = m) <> 40 then raise exception 'refunded the wrong amount'; end if;
  update public.generations set status = 'done' where id = g;

  -- Character registrations: 2 pass, the 3rd stops, a failed one is given back, and the whole
  -- count starts over after 24 hours. A paid pass changes nothing (m has one here).
  update public.service_policy set character_daily_limit = 2;
  v_window := public.reserve_character_registration(m);
  perform public.reserve_character_registration(m);
  v_failed := false;
  begin perform public.reserve_character_registration(m);
  exception when others then if sqlerrm <> 'DAILY_CHARACTER_LIMIT' then raise; end if; v_failed := true; end;
  if not v_failed then raise exception 'the 3rd character passed a limit of 2'; end if;
  h := public.hourly_usage_status(m)->'character';
  if (h->>'used')::int <> 2 or (h->>'limit')::int <> 2 or h->>'nextAt' is null then raise exception 'character status %', h; end if;
  perform public.release_character_registration(m, v_window - interval '1 day');
  if (public.hourly_usage_status(m)->'character'->>'used')::int <> 2 then raise exception 'released another window'; end if;
  perform public.release_character_registration(m, v_window);
  perform public.reserve_character_registration(m);
  update public.character_registration_windows set started_at = now() - interval '23 hours 59 minutes' where owner = m;
  v_failed := false;
  begin perform public.reserve_character_registration(m); exception when others then v_failed := true; end;
  if not v_failed then raise exception 'the window started over too early'; end if;
  update public.character_registration_windows set started_at = now() - interval '24 hours' where owner = m;
  if (public.hourly_usage_status(m)->'character'->>'used')::int <> 0 then raise exception 'an ended window still counts'; end if;
  perform public.reserve_character_registration(m);
  if (public.hourly_usage_status(m)->'character'->>'used')::int <> 1 then raise exception 'the count did not start over'; end if;

  -- Administrator changes: applied and logged once, refused when stale, out of range or unknown.
  update public.service_policy set photo_hourly_limit = 3;
  update public.plans set price_krw = 39000 where id = 'basic';
  select count(*) into i from public.service_policy_changes;
  perform public.change_service_policy(m, 'photo_hourly_limit', 3, 4);
  perform public.change_service_policy(m, 'basic.price_krw', 39000, 41000);
  if (public.current_service_policy()).photo_hourly_limit <> 4 or (select price_krw from public.plans where id = 'basic') <> 41000
    or (select count(*) from public.plans where price_krw = 41000) <> 1 then raise exception 'change not applied'; end if;
  foreach v_before in array array['photo_hourly_limit,3,5,POLICY_CHANGED', 'photo_hourly_limit,4,0,23514', 'basic.price_krw,41000,0,23514',
      'admin.price_krw,0,5000,INVALID_POLICY', 'basic.sort,1,2,INVALID_POLICY', 'id,1,0,INVALID_POLICY'] loop
    v_failed := false;
    begin perform public.change_service_policy(m, split_part(v_before, ',', 1), split_part(v_before, ',', 2)::int, split_part(v_before, ',', 3)::int);
    exception when others then
      if split_part(v_before, ',', 4) not in (sqlerrm, sqlstate) then raise; end if; v_failed := true;
    end;
    if not v_failed then raise exception 'accepted %', v_before; end if;
  end loop;
  if (select count(*) from public.service_policy_changes) <> i + 2 then raise exception 'log count'; end if;
  s := public.admin_service_policy();
  if (s->'values'->>'basic.price_krw')::int <> 41000 or (s->'values'->>'character_daily_limit')::int <> 2 or s->'changes'->0->>'key' <> 'basic.price_krw' then raise exception 'admin view %', s; end if;

  -- Values that would switch a rule off are refused, and a missing row stops requests.
  v_failed := false;
  begin update public.service_policy set pose_credit_cost = 0; exception when check_violation then v_failed := true; end;
  if not v_failed then raise exception 'a zero price was accepted'; end if;
  v_failed := false;
  begin insert into public.service_policy(id) values (false); exception when check_violation then v_failed := true; end;
  if not v_failed then raise exception 'a second row was accepted'; end if;
  delete from public.service_policy;
  v_failed := false;
  begin perform public.reserve_reference_pose_analysis(m); exception when no_data_found then v_failed := true; end;
  if not v_failed then raise exception 'a request passed without a policy'; end if;
  raise notice 'VERIFY_OK';
end $verify$;
rollback;
