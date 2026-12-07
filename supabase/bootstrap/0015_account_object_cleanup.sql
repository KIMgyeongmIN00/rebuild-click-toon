-- Account data is removed in the same transaction that records its file cleanup.
-- The existing 0008 cascade keeps payment records detached from the deleted user.
begin;

create table public.account_object_cleanup (
  id bigint generated always as identity primary key,
  bucket text not null check (bucket in ('refs', 'renders', 'results', 'pose-thumbs', 'avatars')),
  object_path text not null check (object_path <> ''),
  is_folder boolean not null,
  run_after timestamptz not null,
  unique (bucket, object_path, is_folder)
);
create index account_object_cleanup_ready_idx on public.account_object_cleanup(run_after, id);
alter table public.account_object_cleanup enable row level security;
revoke all on table public.account_object_cleanup from public, anon, authenticated;
grant select, update, delete on table public.account_object_cleanup to service_role;

create function public.delete_account_v2(p_owner uuid, p_accept_loss boolean)
returns text
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from auth.users where id = p_owner for update;
  if not found then return 'missing'; end if;

  if not coalesce(p_accept_loss, false) and public.active_paid_order(p_owner) is not null then
    return 'active_pass';
  end if;

  with reference_paths as (
    select c.ref_path as path from public.characters c where c.owner = p_owner
    union all
    select c.thumb_path from public.characters c where c.owner = p_owner
    union all
    select a.path from public.character_assets a where a.owner = p_owner
  ), cleanup(bucket, object_path, is_folder) as (
    select 'refs', r.path, false from reference_paths r
    union all
    select 'refs', split_part(r.path, '/', 1), true from reference_paths r where strpos(r.path, '/') > 1
    union all
    select 'results', g.result_path, false from public.generations g where g.owner = p_owner
    union all
    select 'renders', g.render_path, false from public.generations g where g.owner = p_owner
    union all
    select 'pose-thumbs', s.thumb_path, false from public.saved_poses s where s.owner = p_owner
    union all
    select 'avatars', c.avatar_path, false from public.creator_profiles c where c.user_id = p_owner
    union all
    select 'avatars', c.public_id, true from public.creator_profiles c where c.user_id = p_owner
    union all
    select b.bucket, c.id::text, true
      from public.characters c cross join (values ('renders'), ('results')) b(bucket)
      where c.owner = p_owner
    union all
    select b.bucket, p_owner::text, true from (values ('renders'), ('results'), ('pose-thumbs')) b(bucket)
  )
  insert into public.account_object_cleanup(bucket, object_path, is_folder, run_after)
    select c.bucket, c.object_path, c.is_folder, pg_catalog.clock_timestamp() + interval '20 minutes'
    from cleanup c
    where c.object_path <> ''
    on conflict (bucket, object_path, is_folder) do nothing;

  delete from auth.users where id = p_owner;
  return 'deleted';
end;
$$;

revoke all on function public.delete_account_v2(uuid, boolean) from public, anon, authenticated;
grant execute on function public.delete_account_v2(uuid, boolean) to service_role;

commit;
