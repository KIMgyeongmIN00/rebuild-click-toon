begin;

-- The job owner, the reaper and result recovery share the same locked generation.
alter table public.generations
  add column execution_id uuid,
  add column execution_expires_at timestamptz,
  add column execution_result_path text;

-- Record the pass at debit time, never infer it from the latest purchase when refunding.
alter table public.credit_ledger add column generation_order_id text;
create function public.capture_generation_order() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.generation_order_id := public.active_paid_order(new.user_id);
  if new.generation_order_id is null then raise exception 'GENERATION_MISSING_PASS'; end if;
  return new;
end $$;
revoke all on function public.capture_generation_order() from public, anon, authenticated;
create trigger capture_generation_order before insert on public.credit_ledger
  for each row when (new.reason = 'generation' and new.bucket = 'paid')
  execute function public.capture_generation_order();

create function public.generation_reap_due(g public.generations) returns boolean
language sql stable set search_path = '' as $$
  select g.result_path is null and g.execution_result_path is null
    and (g.execution_expires_at is null or g.execution_expires_at <= now())
    and ((g.status='queued' and g.updated_at < now() - interval '20 minutes')
      or (g.status='processing' and g.updated_at < now() - interval '150 minutes'))
$$;
revoke all on function public.generation_reap_due(public.generations) from public, anon, authenticated;

create function public.generation_reap_candidates() returns table(id uuid)
language sql stable security definer set search_path = '' as $$
  select g.id from public.generations g
  where g.status in ('queued','processing') and public.generation_reap_due(g)
    -- Old paid debits without an order need manual reconciliation. Do not let them block a batch.
    and not exists (select 1 from public.credit_ledger l where l.reason='generation' and l.ref=g.id::text
                    and l.bucket='paid' and l.generation_order_id is null)
  order by g.updated_at, g.id limit 40
$$;
revoke all on function public.generation_reap_candidates() from public, anon, authenticated;
grant execute on function public.generation_reap_candidates() to service_role;

-- A stale attempt, terminal row or protected result returns no row and emits no analytics.
create function public.fail_generation_atomic(
  p_generation uuid, p_message text, p_reap boolean default false, p_attempt_id uuid default null
) returns table(id uuid, owner uuid, kind text, provider text, created_at timestamptz, updated_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  job public.generations%rowtype;
  debit public.credit_ledger%rowtype;
  reversal text;
begin
  select * into job from public.generations g where g.id=p_generation for update;
  if not found or job.status not in ('queued','processing')
    or job.result_path is not null or job.execution_result_path is not null then return; end if;

  if p_reap then
    if not public.generation_reap_due(job) then return; end if;
    p_message := case when job.status='queued' then '시간 초과 — 작업이 시작되지 않음 (backstop reaper)'
      else '시간 초과 — 워커 응답 없음 (backstop reaper)' end;
  elsif job.execution_id is distinct from p_attempt_id then
    return;
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(job.owner::text, 0));
  select * into debit from public.credit_ledger l where l.reason='generation' and l.ref=p_generation::text for update;
  if exists(select 1 from public.credit_ledger l where l.reason='refund' and l.ref=p_generation::text)
    or (debit.id is not null and (debit.user_id<>job.owner or debit.delta>=0)) then
    raise exception 'GENERATION_LEDGER_MISMATCH';
  end if;
  if debit.id is not null then
    perform 1 from public.wallets w where w.user_id=job.owner for update;
    if not found then raise exception 'GENERATION_WALLET_MISSING'; end if;
    if debit.bucket='paid' then
      if debit.generation_order_id is null then raise exception 'GENERATION_PASS_REVIEW'; end if;
      if debit.generation_order_id is distinct from public.active_paid_order(job.owner) then
        select case o.status when 'canceled' then 'revoke' when 'paid' then 'expire' end into reversal
          from public.payment_orders o where o.order_id=debit.generation_order_id and o.user_id=job.owner;
        if reversal is null then raise exception 'GENERATION_PASS_REVIEW'; end if;
      end if;
    end if;
  end if;

  update public.generations g set status='failed', error_message=left(p_message,1000), updated_at=now()
    where g.id=p_generation returning g.* into job;
  if debit.id is not null then
    perform public.credit_refund(p_generation);
    if not exists(select 1 from public.credit_ledger l where l.reason='refund' and l.ref=p_generation::text
        and l.user_id=job.owner and l.bucket=debit.bucket and l.delta=-debit.delta) then
      raise exception 'GENERATION_REFUND_MISMATCH';
    end if;
    if reversal is not null then
      -- The old pass ended. Pair the restoration and its write-off in this transaction.
      insert into public.credit_ledger(user_id, delta, reason, ref, bucket, generation_order_id)
        values (job.owner, debit.delta, reversal, reversal||':refund:'||p_generation, 'paid', debit.generation_order_id);
      update public.wallets w set balance=balance+debit.delta where w.user_id=job.owner;
    end if;
  end if;
  return query select job.id,job.owner,job.kind,job.provider,job.created_at,job.updated_at;
end $$;
revoke all on function public.fail_generation_atomic(uuid,text,boolean,uuid) from public, anon, authenticated;
grant execute on function public.fail_generation_atomic(uuid,text,boolean,uuid) to service_role;

-- Read-only counts, including historical rows that the terminal RPC deliberately skips.
create function public.generation_refund_audit() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'missing', count(*) filter (where g.status='failed' and d.id is not null and r.id is null),
    'completed_refund', count(*) filter (where g.status='done' and r.id is not null),
    'unexpected_refund', count(*) filter (where r.id is not null and (d.id is null or
      r.user_id<>g.owner or d.user_id<>g.owner or r.delta<>-d.delta or r.bucket<>d.bucket)),
    'failed_with_result', count(*) filter (where g.status='failed' and (g.result_path is not null or g.execution_result_path is not null)),
    'unresolved_pass', count(*) filter (where g.status in ('queued','processing','failed') and
      d.bucket='paid' and d.generation_order_id is null and r.id is null)
  )
  from public.generations g
  left join public.credit_ledger d on d.reason='generation' and d.ref=g.id::text
  left join public.credit_ledger r on r.reason='refund' and r.ref=g.id::text
$$;
revoke all on function public.generation_refund_audit() from public, anon, authenticated;
grant execute on function public.generation_refund_audit() to service_role;

commit;
