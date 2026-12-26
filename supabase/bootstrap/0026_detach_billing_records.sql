-- Leaving the service removes what the service shows (account, works, characters, poses,
-- profile page, files). Internal records stay, keyed by the former user id: orders, the
-- whole credit ledger, the profile name and which generations were made. No e-mail, prompt,
-- pose or image is copied. Requires 0008, 0012, 0015, 0022.
begin;

create table public.withdrawn_accounts (
  user_id uuid primary key,
  public_id text,
  nickname text,
  profile_created_at timestamptz,
  plan_id text,
  plan_period_end timestamptz,
  paid_balance integer not null default 0,
  withdrawn_at timestamptz not null default now()
);
create table public.withdrawn_generations (
  id uuid primary key,
  user_id uuid not null references public.withdrawn_accounts(user_id) on delete cascade,
  kind text not null,
  status text not null,
  provider text not null,
  model text,
  created_at timestamptz not null
);
create index withdrawn_generations_user_idx on public.withdrawn_generations(user_id, created_at desc);
alter table public.withdrawn_accounts enable row level security;
alter table public.withdrawn_generations enable row level security;
revoke all on public.withdrawn_accounts, public.withdrawn_generations from public, anon, authenticated, service_role;
grant select on public.withdrawn_accounts, public.withdrawn_generations to service_role;

alter table public.payment_orders add column if not exists former_user_id uuid;
alter table public.credit_ledger alter column user_id drop not null;
alter table public.credit_ledger drop constraint if exists credit_ledger_user_id_fkey;
alter table public.credit_ledger add constraint credit_ledger_user_id_fkey
  foreign key (user_id) references auth.users(id) on delete set null;
alter table public.credit_ledger add column if not exists account_deleted_at timestamptz;
alter table public.credit_ledger add column if not exists former_user_id uuid;
create index if not exists payment_orders_former_user_idx on public.payment_orders(former_user_id) where former_user_id is not null;
create index if not exists credit_ledger_former_user_idx on public.credit_ledger(former_user_id) where former_user_id is not null;

-- 0008's trigger already calls this for payment_orders.
create or replace function public.mark_payment_orders_detached() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.user_id is not null and new.user_id is null then
    new.account_deleted_at := pg_catalog.now();
    new.former_user_id := old.user_id;
  end if;
  return new;
end $$;
drop trigger if exists credit_ledger_detached on public.credit_ledger;
create trigger credit_ledger_detached before update of user_id on public.credit_ledger
  for each row execute function public.mark_payment_orders_detached();

create or replace function public.delete_account_v2(p_owner uuid, p_accept_loss boolean)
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

  insert into public.withdrawn_accounts(user_id, public_id, nickname, profile_created_at, plan_id, plan_period_end, paid_balance)
    select p_owner, c.public_id, c.nickname, c.created_at, up.plan_id, up.current_period_end, coalesce(w.balance, 0)
    from (select p_owner as id) m
    left join public.creator_profiles c on c.user_id = m.id
    left join public.user_plans up on up.user_id = m.id
    left join public.wallets w on w.user_id = m.id;
  insert into public.withdrawn_generations(id, user_id, kind, status, provider, model, created_at)
    select g.id, g.owner, g.kind, g.status, g.provider, g.model, g.created_at
    from public.generations g where g.owner = p_owner;

  delete from auth.users where id = p_owner;
  return 'deleted';
end;
$$;

revoke all on function public.delete_account_v2(uuid, boolean) from public, anon, authenticated;
grant execute on function public.delete_account_v2(uuid, boolean) to service_role;

-- Full erasure after leaving: a guardian's request, a member under 14, or the end of the
-- retention period. Orders and paid entries stay for the law, without the former user id.
create function public.purge_withdrawn_account(p_user uuid) returns text
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from auth.users where id = p_user) then return 'active_account'; end if;
  delete from public.credit_ledger where former_user_id = p_user and bucket = 'free';
  -- Tie a paid return to its order before the generation id that links them is removed.
  update public.credit_ledger r set generation_order_id = d.generation_order_id
    from public.credit_ledger d
    where r.former_user_id = p_user and r.reason = 'refund' and r.generation_order_id is null
      and d.former_user_id = p_user and d.reason = 'generation' and d.ref = r.ref;
  update public.credit_ledger set former_user_id = null,
    ref = case when reason in ('generation', 'refund') or strpos(ref, ':refund:') > 0 then 'purged:' || id::text else ref end
    where former_user_id = p_user;
  update public.payment_orders set former_user_id = null where former_user_id = p_user;
  delete from public.withdrawn_accounts where user_id = p_user;
  return 'purged';
end $$;
revoke all on function public.purge_withdrawn_account(uuid) from public, anon, authenticated;
grant execute on function public.purge_withdrawn_account(uuid) to service_role;

commit;
