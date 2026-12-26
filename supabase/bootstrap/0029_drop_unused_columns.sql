-- Removes stored values that no function, route or script reads, and one replaced RPC.
-- Requires 0010, 0022 and 0023. Apply after them in any order with 0025-0028. No app change is needed.
--
-- NOT additive: the dropped values cannot be brought back without a backup.
-- The functions stop writing the columns first, then the columns go, in one transaction.
-- Signatures, results, errors and grants stay the same (create or replace keeps grants).
--   wallets.free_balance, free_refilled_at   free uses are counted from credit_ledger since 0005
--   job_outbox.payload                       always {"generationId": generation_id}
--   job_delivery_failures.dlq_id             kept for reference only; p_dlq_id is still accepted
--   creator_works(uuid,int,timestamptz)      replaced by creator_works_page_v2 (0014)
begin;
set local lock_timeout = '5s';

create or replace function public.charge_generation_credit(p_owner uuid, p_generation uuid, p_plan text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_kind text; v_cost integer; v_free integer; v_wallet public.wallets%rowtype; v_bucket text; v_delta integer;
begin
  select kind into v_kind from public.generations where id = p_generation;
  v_cost := public.generation_credit_cost(coalesce(v_kind, 'pose'));
  insert into public.wallets(user_id) values (p_owner) on conflict (user_id) do nothing;
  perform public.expire_paid_credits(p_owner);
  select * into v_wallet from public.wallets where user_id = p_owner for update;
  v_free := public.free_credits_available(p_owner, p_plan);
  if v_free >= 1 then
    v_bucket := 'free'; v_delta := 1;
  elsif v_wallet.balance >= v_cost then
    update public.wallets set balance = balance - v_cost, updated_at = pg_catalog.now() where user_id = p_owner;
    v_bucket := 'paid'; v_delta := v_cost;
  else
    raise exception 'INSUFFICIENT_CREDITS';
  end if;
  insert into public.credit_ledger(user_id, delta, reason, ref, bucket) values (p_owner, -v_delta, 'generation', p_generation::text, v_bucket);
end $$;

create or replace function public.credit_refund(p_generation uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_user uuid; v_amount integer; v_bucket text;
begin
  select user_id, -delta, bucket into v_user, v_amount, v_bucket from public.credit_ledger
    where reason = 'generation' and ref = p_generation::text limit 1;
  if v_user is null then return; end if;
  insert into public.credit_ledger(user_id, delta, reason, ref, bucket)
    values (v_user, v_amount, 'refund', p_generation::text, v_bucket) on conflict (reason, ref) do nothing;
  if not found then return; end if;
  -- A free generation comes back through the ledger row alone (free_credits_available counts it).
  if v_bucket is distinct from 'free' then
    update public.wallets set balance = balance + v_amount, updated_at = pg_catalog.now() where user_id = v_user;
  end if;
end $$;

create or replace function public.enqueue_metered_generation(
  p_character_id uuid, p_provider text, p_pose jsonb, p_render_path text,
  p_extra_prompt text, p_idempotency_key text, p_owner uuid, p_kind text,
  p_character_ids uuid[] default null, p_figure_layout jsonb default null,
  p_unlimited boolean default false
) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_ids uuid[]; v_snapshot jsonb; v_plan text;
begin
  if p_owner is null or p_kind not in ('pose','concept') then raise exception 'INVALID_GENERATION_REQUEST'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_owner::text, 0));
  v_ids := coalesce(p_character_ids, array[p_character_id]);
  select pg_catalog.array_agg(id order by first_ord) into v_ids from
    (select id, min(ord) as first_ord from pg_catalog.unnest(v_ids) with ordinality as u(id,ord) group by id) as d;
  if p_idempotency_key is not null then
    select generation_id into v_id from public.generation_policy_events where owner = p_owner and idempotency_key = p_idempotency_key and event_kind = 'initial';
    if v_id is not null then
      if not exists (select 1 from public.generations where id = v_id and owner = p_owner) then raise exception 'IDEMPOTENCY_TARGET_DELETED'; end if;
      if exists (select 1 from public.generations g where g.id = v_id and
          (g.character_id is distinct from p_character_id or g.provider is distinct from p_provider or
           g.pose is distinct from p_pose or g.extra_prompt is distinct from p_extra_prompt or
           g.kind is distinct from p_kind or g.figure_layout is distinct from p_figure_layout))
         or (select pg_catalog.array_agg(character_id order by sort, character_id) from public.generation_characters where generation_id = v_id) is distinct from v_ids
      then raise exception 'IDEMPOTENCY_KEY_CONFLICT'; end if;
      return v_id;
    end if;
    if exists (select 1 from public.generation_policy_events where owner = p_owner and idempotency_key = p_idempotency_key) then raise exception 'IDEMPOTENCY_KEY_CONFLICT'; end if;
  end if;
  if exists (select 1 from public.generations where owner = p_owner and status in ('queued','processing')) then raise exception 'GENERATION_IN_PROGRESS'; end if;
  if not public.is_hourly_test_exempt(p_owner) and (select count(*) from public.generation_policy_events where owner = p_owner and event_kind = 'initial' and created_at > pg_catalog.now() - interval '1 hour') >= 3
    then raise exception 'HOURLY_GENERATION_LIMIT'; end if;
  perform 1 from public.characters where owner = p_owner and id = any(v_ids) order by id for share;
  if p_character_id is null or not coalesce(p_character_id = any(v_ids), false) or exists (
    select 1 from pg_catalog.unnest(v_ids) as ids(id) where ids.id is null or not exists
      (select 1 from public.characters c where c.id = ids.id and c.owner = p_owner and c.deleted_at is null)
  ) then raise exception 'INVALID_CHARACTER_OWNER'; end if;
  v_snapshot := public.generation_character_snapshot(p_owner, v_ids);
  insert into public.generations (character_id, owner, provider, pose, render_path, extra_prompt,
    idempotency_key, status, kind, figure_layout, input_snapshot_required)
  values (p_character_id, p_owner, p_provider, p_pose, p_render_path, p_extra_prompt,
    p_idempotency_key, 'queued', p_kind, p_figure_layout, true) returning id into v_id;
  v_plan := public.effective_plan_id(p_owner);
  if p_unlimited is distinct from true and v_plan <> 'admin' then
    perform public.charge_generation_credit(p_owner, v_id, v_plan);
  end if;
  insert into public.generation_characters (generation_id, character_id, owner, sort)
    select v_id, ids.id, p_owner, (ids.ord-1)::integer from pg_catalog.unnest(v_ids) with ordinality as ids(id,ord);
  insert into public.job_outbox (generation_id) values (v_id);
  insert into public.generation_policy_events(generation_id, owner, root_id, event_kind, idempotency_key, character_snapshot)
    values (v_id, p_owner, v_id, 'initial', p_idempotency_key, v_snapshot);
  return v_id;
end $$;

create or replace function public.enqueue_quality_retry(p_owner uuid, p_generation_id uuid, p_idempotency_key text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_source public.generations%rowtype; v_event public.generation_policy_events%rowtype;
  v_id uuid; v_ids uuid[]; v_snapshot jsonb;
begin
  if p_owner is null or p_generation_id is null or nullif(p_idempotency_key, '') is null then raise exception 'INVALID_RETRY_REQUEST'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_owner::text, 0));
  select * into v_event from public.generation_policy_events where owner = p_owner and generation_id = p_generation_id;
  if not found then raise exception 'RETRY_NOT_FOUND'; end if;
  select generation_id into v_id from public.generation_policy_events
    where owner = p_owner and idempotency_key = p_idempotency_key and event_kind = 'quality_retry' and root_id = v_event.root_id;
  if v_id is not null then
    if not exists (select 1 from public.generations where id = v_id and owner = p_owner) then raise exception 'IDEMPOTENCY_TARGET_DELETED'; end if;
    return v_id;
  end if;
  if exists (select 1 from public.generation_policy_events where owner = p_owner and idempotency_key = p_idempotency_key) then raise exception 'IDEMPOTENCY_KEY_CONFLICT'; end if;
  select * into v_source from public.generations where id = p_generation_id and owner = p_owner;
  if not found then raise exception 'RETRY_NOT_FOUND'; end if;
  if v_source.status <> 'done' then raise exception 'RETRY_SOURCE_NOT_DONE'; end if;
  if v_event.character_snapshot is null then raise exception 'RETRY_SNAPSHOT_UNAVAILABLE'; end if;
  if exists (select 1 from public.generations where owner = p_owner and status in ('queued','processing')) then raise exception 'GENERATION_IN_PROGRESS'; end if;
  if (select count(*) from public.generation_policy_events where owner = p_owner and root_id = v_event.root_id and event_kind = 'quality_retry') >= 2 then raise exception 'RETRY_LIMIT_REACHED'; end if;
  select pg_catalog.array_agg(character_id order by sort, character_id) into v_ids from public.generation_characters where generation_id = p_generation_id and owner = p_owner;
  perform 1 from public.characters where owner = p_owner and id = any(v_ids) order by id for share;
  v_snapshot := public.generation_character_snapshot(p_owner, v_ids);
  if v_snapshot is distinct from v_event.character_snapshot then raise exception 'RETRY_INPUT_CHANGED'; end if;
  insert into public.generations (character_id, owner, provider, pose, render_path, extra_prompt, idempotency_key, status, kind, figure_layout, input_snapshot_required)
    values (v_source.character_id, p_owner, v_source.provider, v_source.pose, v_source.render_path, v_source.extra_prompt,
      p_idempotency_key, 'queued', v_source.kind, v_source.figure_layout, true) returning id into v_id;
  insert into public.generation_characters (generation_id, character_id, owner, sort)
    select v_id, character_id, owner, sort from public.generation_characters where generation_id = p_generation_id and owner = p_owner;
  insert into public.job_outbox (generation_id) values (v_id);
  insert into public.generation_policy_events(generation_id, owner, root_id, event_kind, idempotency_key, character_snapshot)
    values (v_id, p_owner, v_event.root_id, 'quality_retry', p_idempotency_key, v_event.character_snapshot);
  return v_id;
end $$;

create or replace function public.record_generation_delivery_failure(p_message_id text, p_dlq_id text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare v_outbox uuid; v_generation uuid; v_new boolean;
begin
  if coalesce(p_message_id, '') = '' or pg_catalog.char_length(p_message_id) > 200 then raise exception 'INVALID_MESSAGE_ID'; end if;
  select o.id, o.generation_id into v_outbox, v_generation from public.job_outbox o
    where o.message_id = p_message_id order by o.created_at limit 1 for update;
  insert into public.job_delivery_failures (message_id, outbox_id)
    values (p_message_id, v_outbox)
    on conflict (message_id) do update set seen_count = public.job_delivery_failures.seen_count + 1, last_seen_at = pg_catalog.now()
    returning (xmax = 0) into v_new;
  if not v_new then return 'duplicate'; end if;
  if v_outbox is null then return 'unknown'; end if;
  update public.job_outbox o set delivery_expires_at = pg_catalog.now(), last_error = 'delivery_failed'
    where o.id = v_outbox and o.status = 'sent';
  update public.generations g set execution_expires_at = pg_catalog.now()
    where g.id = v_generation and g.status = 'queued' and g.execution_id is null;
  return 'matched';
end $$;

alter table public.wallets drop column free_balance, drop column free_refilled_at;
alter table public.job_outbox drop column payload;
alter table public.job_delivery_failures drop column dlq_id;
drop function if exists public.creator_works(uuid, int, timestamptz);

commit;
