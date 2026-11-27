-- Run after 0009. Everything is rolled back.
begin;
insert into auth.users(id) values ('f1000000-0000-4000-8000-000000000091');
do $$
declare member uuid := 'f1000000-0000-4000-8000-000000000091';
begin
  insert into public.reference_pose_usage(owner, model, outcome, people, duration_ms, observe_input_tokens, observe_output_tokens, estimate_input_tokens, estimate_output_tokens)
    values (member, 'gpt-test', 'ok', 1, 1200, 1500, 300, 9000, 800);
  begin
    insert into public.reference_pose_usage(owner, model, outcome) values (member, 'gpt-test', 'weird');
    raise exception 'bad outcome accepted';
  exception when check_violation then null;
  end;
  if has_table_privilege('authenticated', 'public.reference_pose_usage', 'select') then raise exception 'members can read usage'; end if;
  delete from auth.users where id = member;
  if (select count(*) from public.reference_pose_usage where model = 'gpt-test' and owner is null) <> 1 then raise exception 'usage not kept after deletion'; end if;
  raise notice 'VERIFY_OK';
end $$;
rollback;
