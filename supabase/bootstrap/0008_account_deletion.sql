-- Account deletion keeps payment records (2026-11-27). 전자상거래법 시행령 제6조: records of
-- payment and of contracts / withdrawals are kept for 5 years. Deleting a user now detaches
-- their payment_orders (user_id set to null) instead of deleting them; everything else that
-- belongs to the user still cascades. Stored files are removed by the app before the user is.

alter table public.payment_orders alter column user_id drop not null;
alter table public.payment_orders drop constraint if exists payment_orders_user_id_fkey;
alter table public.payment_orders add constraint payment_orders_user_id_fkey
  foreign key (user_id) references auth.users(id) on delete set null;
alter table public.payment_orders add column if not exists account_deleted_at timestamptz;

create or replace function public.mark_payment_orders_detached() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.user_id is not null and new.user_id is null then new.account_deleted_at := pg_catalog.now(); end if;
  return new;
end $$;
drop trigger if exists payment_orders_detached on public.payment_orders;
create trigger payment_orders_detached before update of user_id on public.payment_orders
  for each row execute function public.mark_payment_orders_detached();
