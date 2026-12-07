-- Run after 0015. Fixtures and queue rows are rolled back.
begin;
set constraints all immediate;

do $$
declare
  member constant uuid := 'f1500000-0000-4000-8000-000000000001';
  other_member constant uuid := 'f1500000-0000-4000-8000-000000000002';
  character_id constant uuid := 'f1500000-0000-4000-8000-000000000010';
  generation_id constant uuid := 'f1500000-0000-4000-8000-000000000020';
  pose_id constant uuid := 'f1500000-0000-4000-8000-000000000030';
  profile_id constant text := 'f1500f1500';
begin
  insert into auth.users(id) values (member), (other_member);
  insert into public.characters(id, owner, name, ref_path, thumb_path)
    values (character_id, member, 'Fixture', 'verify-0015/ref.webp', 'verify-0015/thumb.webp');
  insert into public.character_assets(character_id, owner, kind, path)
    values (character_id, member, 'side', 'verify-0015-side/ref.webp');
  insert into public.generations(id, character_id, owner, provider, status, pose, result_path, render_path)
    values (generation_id, character_id, member, 'openai', 'done', '{}', 'verify-0015/result.webp', 'verify-0015/render.webp');
  insert into public.saved_poses(id, owner, name, scope, data, thumb_path)
    values (pose_id, member, 'Fixture', 'scene', '{}', 'verify-0015/pose.webp');
  insert into public.creator_profiles(user_id, public_id, avatar_path)
    values (member, profile_id, profile_id || '/0011223344556677.webp');
  insert into public.payment_orders(order_id, user_id, pack_id, amount, credits, status, provider)
    values ('verify-0015-pass', member, 'basic', 39000, 1000, 'paid', 'payapp');
  insert into public.user_plans(user_id, plan_id, source, payment_order_id, current_period_end)
    values (member, 'basic', 'payment', 'verify-0015-pass', now() + interval '1 day')
    on conflict (user_id) do update set plan_id = excluded.plan_id, source = excluded.source,
      payment_order_id = excluded.payment_order_id, current_period_end = excluded.current_period_end;

  if public.delete_account_v2(member, false) <> 'active_pass' then raise exception 'paid pass requires consent'; end if;
  if not exists (select 1 from auth.users where id = member)
    or exists (select 1 from public.account_object_cleanup where object_path like 'verify-0015%')
  then raise exception 'consent refusal mutated account'; end if;

  begin
    if public.delete_account_v2(member, true) <> 'deleted' then raise exception 'fixture account not deleted'; end if;
    raise exception using errcode = 'P0015', message = 'force transaction rollback';
  exception when sqlstate 'P0015' then null;
  end;
  if not exists (select 1 from auth.users where id = member)
    or exists (select 1 from public.account_object_cleanup where object_path like 'verify-0015%')
  then raise exception 'database rollback left partially deleted state'; end if;

  if public.delete_account_v2(member, true) <> 'deleted' then raise exception 'fixture account not deleted'; end if;
  if exists (select 1 from auth.users where id = member)
    or exists (select 1 from public.creator_profiles where user_id = member)
    or exists (select 1 from public.generations where id = generation_id)
    or exists (select 1 from public.saved_poses where id = pose_id)
    or not exists (select 1 from auth.users where id = other_member)
  then raise exception 'account data deletion or ownership isolation failed'; end if;

  if not exists (select 1 from public.payment_orders
    where order_id = 'verify-0015-pass' and user_id is null and account_deleted_at is not null)
  then raise exception 'payment record detached incorrectly'; end if;

  if exists (
    select 1 from (values
      ('refs', 'verify-0015/ref.webp', false), ('refs', 'verify-0015/thumb.webp', false),
      ('refs', 'verify-0015-side/ref.webp', false), ('refs', 'verify-0015-side', true),
      ('results', 'verify-0015/result.webp', false), ('renders', 'verify-0015/render.webp', false),
      ('pose-thumbs', 'verify-0015/pose.webp', false), ('pose-thumbs', member::text, true),
      ('results', character_id::text, true), ('renders', character_id::text, true),
      ('avatars', profile_id || '/0011223344556677.webp', false), ('avatars', profile_id, true)
    ) as expected(bucket, path, folder)
    where not exists (
      select 1 from public.account_object_cleanup q
      where q.bucket = expected.bucket and q.object_path = expected.path and q.is_folder = expected.folder
        and q.run_after > now()
    )
  ) then raise exception 'durable or delayed cleanup is missing'; end if;

  if public.delete_account_v2(member, true) <> 'missing' then raise exception 'duplicate deletion failed'; end if;
  if has_function_privilege('anon', 'public.delete_account_v2(uuid,boolean)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.delete_account_v2(uuid,boolean)', 'EXECUTE')
    or not has_function_privilege('service_role', 'public.delete_account_v2(uuid,boolean)', 'EXECUTE')
    or has_table_privilege('authenticated', 'public.account_object_cleanup', 'SELECT')
    or has_table_privilege('anon', 'public.account_object_cleanup', 'SELECT')
    or not (select relrowsecurity from pg_catalog.pg_class where oid = 'public.account_object_cleanup'::regclass)
  then raise exception 'cleanup grants or RLS unsafe'; end if;
end $$;
select 'VERIFY_OK';
rollback;
