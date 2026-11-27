-- Run after 0008. Rolled back.
begin;
insert into auth.users(id) values ('f1000000-0000-4000-8000-000000000081');
insert into public.characters(id,owner,name,ref_path) values ('f2000000-0000-4000-8000-000000000081','f1000000-0000-4000-8000-000000000081','delete fixture','fixture');
insert into public.payment_orders(order_id, user_id, pack_id, amount, credits, status, provider)
  values ('pa_v8_1', 'f1000000-0000-4000-8000-000000000081', 'basic', 39000, 1000, 'paid', 'payapp');
delete from auth.users where id = 'f1000000-0000-4000-8000-000000000081';
do $$ begin
  if exists (select 1 from public.characters where id = 'f2000000-0000-4000-8000-000000000081') then raise exception 'characters kept'; end if;
  if not exists (select 1 from public.payment_orders where order_id = 'pa_v8_1' and user_id is null and account_deleted_at is not null) then raise exception 'payment record lost'; end if;
  raise notice 'VERIFY_OK';
end $$;
rollback;
