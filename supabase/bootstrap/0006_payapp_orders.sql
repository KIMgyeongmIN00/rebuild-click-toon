-- PayApp one-month plan passes (2026-11-27). The server creates a pending payment_orders row,
-- the buyer pays in the PayApp window, and PayApp's feedback call (verified on the server:
-- userid, linkkey, linkval, hash, price) completes it here. Completing marks the order paid
-- and activates the plan for one month with its monthly credits, in one transaction.

alter table public.payment_orders add column if not exists provider text not null default 'toss'
  check (provider in ('toss', 'inicis', 'payapp'));
create unique index if not exists payment_orders_payapp_mul_no_idx on public.payment_orders(payment_key)
  where provider = 'payapp' and payment_key is not null;

-- Called by the feedback handler after verification. Idempotent: the same paid order returns 'already_paid'.
create or replace function public.complete_payapp_order(p_order_id text, p_mul_no text, p_price integer, p_pay_type text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_order public.payment_orders%rowtype;
begin
  select * into v_order from public.payment_orders where order_id = p_order_id and provider = 'payapp' for update;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;
  if v_order.amount <> p_price then raise exception 'PRICE_MISMATCH'; end if;
  if v_order.status = 'paid' then
    if v_order.payment_key is distinct from p_mul_no then raise exception 'ORDER_ALREADY_PAID_OTHER'; end if;
    return 'already_paid';
  end if;
  if v_order.status <> 'pending' then raise exception 'ORDER_NOT_PENDING'; end if;
  update public.payment_orders set status = 'paid', payment_key = p_mul_no, method = p_pay_type,
    approved_at = pg_catalog.now(), updated_at = pg_catalog.now() where order_id = p_order_id;
  perform public.activate_paid_plan(v_order.user_id, p_order_id);
  return 'paid';
end $$;

-- A request cancelled before payment, or a payment cancelled afterwards. A cancelled paid order is
-- only marked here; taking back the plan and credits is an operator decision (see the refund policy).
create or replace function public.cancel_payapp_order(p_order_id text, p_mul_no text, p_reason text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_order public.payment_orders%rowtype;
begin
  select * into v_order from public.payment_orders where order_id = p_order_id and provider = 'payapp' for update;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;
  if v_order.status = 'canceled' then return 'already_canceled'; end if;
  if v_order.status = 'paid' and v_order.payment_key is distinct from p_mul_no then raise exception 'ORDER_ALREADY_PAID_OTHER'; end if;
  update public.payment_orders set status = 'canceled', fail_message = left(p_reason, 200),
    payment_key = coalesce(payment_key, p_mul_no), updated_at = pg_catalog.now() where order_id = p_order_id;
  return case when v_order.status = 'paid' then 'paid_canceled' else 'canceled' end;
end $$;

revoke all on function public.complete_payapp_order(text, text, integer, text) from public, anon, authenticated;
revoke all on function public.cancel_payapp_order(text, text, text) from public, anon, authenticated;
grant execute on function public.complete_payapp_order(text, text, integer, text) to service_role;
grant execute on function public.cancel_payapp_order(text, text, text) to service_role;
