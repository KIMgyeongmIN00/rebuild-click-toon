-- All fixtures and requests are rolled back; no provider call is made.
begin;
insert into auth.users(id) values ('f1000000-0000-4000-8000-000000000003');
insert into public.characters(id,owner,name,ref_path) values ('f2000000-0000-4000-8000-000000000003','f1000000-0000-4000-8000-000000000003','quota fixture','fixture');
do $$
declare ordinary uuid := 'f1000000-0000-4000-8000-000000000003';
  exempt uuid; character uuid := 'f2000000-0000-4000-8000-000000000003';
  generation uuid; test_character uuid; rejected boolean; i integer; status jsonb;
begin
  if has_function_privilege('authenticated','public.reserve_reference_pose_analysis(uuid)','execute') or has_function_privilege('authenticated','public.hourly_usage_status(uuid)','execute') then raise exception 'privilege violation'; end if;
  for exempt in select unnest(array['d4d56f30-0e0a-4d19-ab86-ba2de42d3cc4'::uuid,'4bdf9c63-2b6c-44d4-841d-010fb361014a'::uuid,'f1473558-f78e-4aac-b99c-b873db075117'::uuid,'8f3bb37a-1833-480a-914a-a80981250dfc'::uuid,'067dff45-509a-4878-857f-f547951014ab'::uuid]) loop
    if not public.is_hourly_test_exempt(exempt) then raise exception 'missing exemption'; end if;
    for i in 1..4 loop perform public.reserve_reference_pose_analysis(exempt); end loop;
    test_character := gen_random_uuid();
    insert into public.characters(id,owner,name,ref_path) values (test_character,exempt,'quota fixture','fixture');
    for i in 1..4 loop
      generation := public.enqueue_metered_generation(test_character,'google','{}',null,null,'test-quota-' || test_character::text || '-' || i,exempt,'pose',array[test_character],null,true);
      update public.generations set status='failed' where id=generation;
    end loop;
  end loop;
  if public.is_hourly_test_exempt(ordinary) then raise exception 'ordinary user exempt'; end if;
  for i in 1..3 loop
    perform public.reserve_reference_pose_analysis(ordinary);
    generation := public.enqueue_metered_generation(character,'google','{}',null,null,'quota-' || i,ordinary,case when i=2 then 'concept' else 'pose' end,array[character],null,true);
    update public.generations set status='failed' where id=generation;
  end loop;
  status := public.hourly_usage_status(ordinary);
  if (status->'generation'->>'used')::int <> 3 or (status->'reference'->>'used')::int <> 3 or status->'reference'->>'nextAt' is null then raise exception 'status mismatch: %',status; end if;
  rejected := false;
  begin perform public.reserve_reference_pose_analysis(ordinary); exception when others then if sqlerrm='HOURLY_REFERENCE_LIMIT' then rejected:=true; else raise; end if; end;
  if not rejected then raise exception 'reference limit bypass'; end if;
  rejected := false;
  begin perform public.enqueue_metered_generation(character,'google','{}',null,null,'quota-4',ordinary,'pose',array[character],null,true); exception when others then if sqlerrm='HOURLY_GENERATION_LIMIT' then rejected:=true; else raise; end if; end;
  if not rejected then raise exception 'generation limit bypass'; end if;
  update public.reference_pose_policy_events set created_at=now()-interval '61 minutes' where owner=ordinary;
  update public.generation_policy_events set created_at=now()-interval '61 minutes' where owner=ordinary;
  perform public.reserve_reference_pose_analysis(ordinary);
  perform public.enqueue_metered_generation(character,'google','{}',null,null,'quota-4',ordinary,'pose',array[character],null,true);
end $$;
rollback;
