-- Synthetic PAY-01 regression. Changes to this catalog are rolled back.
begin;
do $$
declare
  u uuid := gen_random_uuid();
  first_id text := 'pa_' || replace(gen_random_uuid()::text,'-','');
  second_id text := 'pa_' || replace(gen_random_uuid()::text,'-','');
  legacy_id text := 'pa_' || replace(gen_random_uuid()::text,'-','');
  version text;
  quote jsonb;
begin
  if has_function_privilege('anon','public.payapp_catalog()','EXECUTE') or
     has_function_privilege('authenticated','public.create_payapp_order(uuid,text,text,text)','EXECUTE') or
     not has_function_privilege('service_role','public.create_payapp_order(uuid,text,text,text)','EXECUTE')
  then raise exception 'invalid grants'; end if;
  insert into auth.users(id) values (u);
  update public.plans set price_krw=39000, monthly_credits=1000 where id='basic';
  select offer->>'version' into strict version
    from jsonb_array_elements(public.payapp_catalog()->'plans') offer where offer->>'id'='basic';
  if version is distinct from 'basic:39000:1000:20:10:Basic' then raise exception 'legacy quote drift'; end if;
  update public.plans set monthly_credits=1100 where id='basic';
  begin
    perform public.create_payapp_order(u,first_id,'basic',version);
    raise exception 'stale credits accepted';
  exception when raise_exception then if sqlerrm <> 'PLAN_CHANGED' then raise; end if; end;
  update public.plans set monthly_credits=1000, price_krw=40000 where id='basic';
  begin
    perform public.create_payapp_order(u,first_id,'basic',version);
    raise exception 'stale price accepted';
  exception when raise_exception then if sqlerrm <> 'PLAN_CHANGED' then raise; end if; end;
  update public.plans set price_krw=39000 where id='basic';
  perform public.create_payapp_order(u,first_id,'basic',version);
  perform public.create_payapp_order(u,second_id,'basic',version);
  insert into public.payment_orders(order_id,user_id,pack_id,amount,credits,status,provider)
    values(legacy_id,u,'basic',39000,1000,'pending','payapp');
  update public.plans set monthly_credits=1100, price_krw=40000 where id='basic';
  begin
    perform public.complete_payapp_order(first_id,first_id,40000,'card');
    raise exception 'accepted wrong price';
  exception when raise_exception then if sqlerrm <> 'PRICE_MISMATCH' then raise; end if; end;
  if public.complete_payapp_order(first_id,first_id,39000,'card') <> 'paid' then raise exception 'payment failed'; end if;
  if public.complete_payapp_order(first_id,first_id,39000,'card') <> 'already_paid' then raise exception 'duplicate payment'; end if;
  if public.complete_payapp_order(second_id,second_id,39000,'card') <> 'needs_refund' then raise exception 'second pass'; end if;
  if public.complete_payapp_order(second_id,second_id,39000,'card') <> 'refund_pending' then raise exception 'duplicate refund'; end if;
  begin
    perform public.complete_payapp_order(second_id,first_id,39000,'card');
    raise exception 'refunded unrelated payment';
  exception when raise_exception then if sqlerrm <> 'ORDER_ALREADY_PAID_OTHER' then raise; end if; end;
  perform public.cancel_payapp_order(second_id,second_id,'second');
  quote := public.payapp_refund_quote(first_id);
  if (select credits from public.payment_orders where order_id=first_id) is distinct from 1000
    or (select balance from public.wallets where user_id=u) is distinct from 1000
    or (select sum(delta) from public.credit_ledger where user_id=u and reason='topup') is distinct from 1000
    or (public.credit_status(u)#>>'{plan,monthlyCredits}') is distinct from '1000'
    or (quote->>'credits') is distinct from '1000' or (quote->>'refund') is distinct from '39000'
  then raise exception 'snapshot mismatch'; end if;
  update public.wallets set balance=750 where user_id=u;
  if (public.payapp_refund_quote(first_id)->>'refund') is distinct from '29250' then raise exception 'partial quote'; end if;
  perform public.cancel_payapp_order(first_id,first_id,'cancel');
  if public.cancel_payapp_order(first_id,first_id,'cancel') <> 'already_canceled' then raise exception 'double cancel'; end if;
  if (select balance from public.wallets where user_id=u) is distinct from 0
    or (select sum(delta) from public.credit_ledger where user_id=u and reason='revoke') is distinct from -750
  then raise exception 'wrong revocation'; end if;
  begin
    perform public.complete_payapp_order(first_id,first_id,39000,'card');
    raise exception 'paid after cancellation';
  exception when raise_exception then if sqlerrm <> 'ORDER_NOT_PENDING' then raise; end if; end;
  perform public.complete_payapp_order(legacy_id,legacy_id,39000,'card');
  if (select balance from public.wallets where user_id=u) is distinct from 1000 then raise exception 'legacy mismatch'; end if;
end $$;
select 'VERIFY_OK' as result;
rollback;
