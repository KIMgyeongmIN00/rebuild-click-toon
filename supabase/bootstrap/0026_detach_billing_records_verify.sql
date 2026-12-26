-- Run after 0026. Rolled back.
begin;
set constraints all immediate;
do $$
declare
  member constant uuid := 'f2600000-0000-4000-8000-000000000001';
  other constant uuid := 'f2600000-0000-4000-8000-000000000002';
  hero constant uuid := 'f2600000-0000-4000-8000-000000000003';
  used constant uuid := 'f2600000-0000-4000-8000-000000000011';
  returned constant uuid := 'f2600000-0000-4000-8000-000000000012';
  free_use constant uuid := 'f2600000-0000-4000-8000-000000000013';
  pass constant text := 'pa_00000000000000000000000000002601';
begin
  insert into auth.users(id) values (member), (other);
  insert into public.creator_profiles(user_id, public_id, nickname) values (member, 'f2600f2600', '검증작가26');
  insert into public.characters(id, owner, name, ref_path) values (hero, member, 'Fixture', 'verify-0026/ref.webp');
  insert into public.generations(id, character_id, owner, provider, status, pose, prompt)
    values (used, hero, member, 'openai', 'done', '{}', 'private prompt');
  insert into public.payment_orders(order_id, user_id, pack_id, amount, credits, status, provider)
    values (pass, member, 'basic', 39000, 1000, 'pending', 'payapp');
  if public.complete_payapp_order(pass, 'verify-0026', 39000, 'card') <> 'paid' then raise exception 'payment fixture'; end if;
  insert into public.credit_ledger(user_id, delta, reason, ref, bucket) values
    (member, -20, 'generation', used::text, 'paid'),
    (member, -20, 'generation', returned::text, 'paid'),
    (member, 20, 'refund', returned::text, 'paid'),
    (member, -1, 'generation', free_use::text, 'free'),
    (other, 5, 'adjust', 'verify-0026-other', 'paid');
  if public.purge_withdrawn_account(member) <> 'active_account' then raise exception 'purged an active account'; end if;

  if public.delete_account_v2(member, true) <> 'deleted' then raise exception 'not deleted'; end if;
  -- Gone from the service.
  if exists (select 1 from auth.users where id = member) or exists (select 1 from public.generations where owner = member)
    or exists (select 1 from public.characters where owner = member) or exists (select 1 from public.creator_profiles where user_id = member)
    or exists (select 1 from public.wallets where user_id = member) or exists (select 1 from public.user_plans where user_id = member)
  then raise exception 'service data kept'; end if;
  -- Kept inside, traceable by the former id.
  if (select count(*) from public.payment_orders where order_id = pass and user_id is null and former_user_id = member
      and account_deleted_at is not null and payment_key = 'verify-0026' and amount = 39000) <> 1 then raise exception 'order lost'; end if;
  if (select count(*) from public.credit_ledger where former_user_id = member and user_id is null and account_deleted_at is not null) <> 5
    or not exists (select 1 from public.credit_ledger where former_user_id = member and ref = free_use::text and bucket = 'free')
  then raise exception 'ledger lost'; end if;
  if (select nickname || plan_id from public.withdrawn_accounts where user_id = member) is distinct from '검증작가26basic'
    or (select count(*) from public.withdrawn_generations g join public.credit_ledger l on l.ref = g.id::text
        where g.id = used and g.user_id = member and l.delta = -20) <> 1 then raise exception 'activity not traceable'; end if;
  if (select count(*) from public.credit_ledger where user_id = other and former_user_id is null and account_deleted_at is null) <> 1
  then raise exception 'another member changed'; end if;
  if public.cancel_payapp_order(pass, 'verify-0026', 'late cancel') <> 'paid_canceled' then raise exception 'late cancel failed'; end if;

  if public.purge_withdrawn_account(member) <> 'purged' then raise exception 'not purged'; end if;
  if exists (select 1 from public.withdrawn_accounts where user_id = member) or exists (select 1 from public.withdrawn_generations where user_id = member)
    or exists (select 1 from public.credit_ledger where former_user_id = member) or exists (select 1 from public.payment_orders where former_user_id = member)
    or exists (select 1 from public.credit_ledger l, unnest(array[used, returned, free_use]) g where strpos(l.ref, g::text) > 0)
  then raise exception 'purge left a trace'; end if;
  if (select sum(delta) from public.credit_ledger where generation_order_id = pass or ref = 'plan:' || pass) is distinct from 980::bigint
  then raise exception 'paid history lost in purge'; end if;

  if has_function_privilege('authenticated', 'public.delete_account_v2(uuid,boolean)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.purge_withdrawn_account(uuid)', 'EXECUTE')
    or has_table_privilege('authenticated', 'public.withdrawn_accounts', 'SELECT')
    or has_table_privilege('anon', 'public.withdrawn_generations', 'SELECT')
    or not has_table_privilege('service_role', 'public.withdrawn_accounts', 'SELECT')
  then raise exception 'unsafe grants'; end if;
end $$;
select 'VERIFY_OK' as result;
rollback;
