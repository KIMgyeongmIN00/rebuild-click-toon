-- 신규 프로젝트 전용 빈 DB 부트스트랩 초안. 기존 0001~0013과 함께 사용하지 않는다.
-- 대상 확인·격리 DB 테스트 전 원격 적용 금지. 전체를 단일 트랜잭션으로 실행한다.
begin;

do $$
begin
  if exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
             where n.nspname = 'public' and c.relname in
             ('characters','character_assets','generations','generation_characters','job_outbox','wallets','credit_ledger','payment_orders'))
     or exists (select 1 from storage.buckets where id in ('refs','renders','results'))
     or exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                where n.nspname = 'public' and p.proname in
                ('handle_new_user','enqueue_generation','enqueue_metered_generation','soft_delete_character','credit_refund','credit_topup','complete_inicis_review'))
  then raise exception 'REBUILD_BOOTSTRAP_COLLISION: inspect existing objects before applying'; end if;
end $$;

create extension if not exists pgcrypto;

create table public.characters (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null references auth.users(id) on delete cascade,
  name text not null,
  ref_path text not null,
  thumb_path text,
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (id, owner)
);
create index characters_owner_created_idx on public.characters(owner, created_at desc) where deleted_at is null;

create table public.character_assets (
  id uuid primary key default gen_random_uuid(),
  character_id uuid not null,
  owner uuid not null,
  kind text not null check (kind in ('front','side','back','extra')),
  path text not null,
  sort integer not null default 0,
  created_at timestamptz not null default now(),
  foreign key (character_id, owner) references public.characters(id, owner) on delete cascade
);
create index character_assets_char_idx on public.character_assets(character_id, kind, sort);
create index character_assets_owner_idx on public.character_assets(owner);

create table public.generations (
  id uuid primary key default gen_random_uuid(),
  character_id uuid not null,
  owner uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider in ('google','openai')),
  kind text not null default 'pose' check (kind in ('pose','concept')),
  status text not null default 'queued' check (status in ('queued','processing','done','failed')),
  model text,
  prompt text,
  pose jsonb not null,
  figure_layout jsonb,
  result_path text,
  render_path text,
  extra_prompt text,
  error_message text,
  idempotency_key text,
  attempts integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, owner),
  foreign key (character_id, owner) references public.characters(id, owner) deferrable initially deferred
);
create index generations_owner_created_idx on public.generations(owner, created_at desc);
create index generations_char_idx on public.generations(character_id, created_at desc);
create index generations_status_idx on public.generations(status, updated_at);
create unique index generations_owner_idem_uidx on public.generations(owner, idempotency_key) where idempotency_key is not null;
create unique index generations_one_active_owner_uidx on public.generations(owner) where status in ('queued','processing');

create table public.generation_characters (
  generation_id uuid not null,
  character_id uuid not null,
  owner uuid not null,
  sort integer not null default 0,
  primary key (generation_id, character_id),
  foreign key (generation_id, owner) references public.generations(id, owner) on delete cascade,
  foreign key (character_id, owner) references public.characters(id, owner) deferrable initially deferred
);
create index generation_characters_character_idx on public.generation_characters(character_id, sort);
create index generation_characters_owner_idx on public.generation_characters(owner);

create table public.job_outbox (
  id uuid primary key default gen_random_uuid(),
  generation_id uuid not null references public.generations(id) on delete cascade,
  payload jsonb not null,
  status text not null default 'pending' check (status in ('pending','sent','failed')),
  attempts integer not null default 0,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index job_outbox_pending_idx on public.job_outbox(status, created_at) where status = 'pending';

-- 현행 마이페이지/실패 처리 API 호환용. 베타에서 결제·충전은 제공하지 않는다.
create table public.wallets (
  user_id uuid primary key references auth.users(id) on delete cascade,
  balance integer not null default 0 check (balance >= 0),
  updated_at timestamptz not null default now()
);
create table public.credit_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  delta integer not null,
  reason text not null check (reason in ('topup','generation','refund','adjust')),
  ref text,
  created_at timestamptz not null default now(),
  unique (reason, ref)
);
create index credit_ledger_user_idx on public.credit_ledger(user_id, created_at desc);

-- 승인/환불 기능은 만들지 않는다. 남아 있는 읽기 코드와 호환되는 빈 주문 테이블.
create table public.payment_orders (
  order_id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  pack_id text not null,
  amount integer not null check (amount > 0),
  credits integer not null default 0,
  status text not null default 'pending' check (status in ('pending','paid','failed','canceled')),
  payment_key text,
  method text,
  approved_at timestamptz,
  fail_code text,
  fail_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index payment_orders_user_idx on public.payment_orders(user_id, created_at desc);
create unique index payment_orders_payment_key_idx on public.payment_orders(payment_key) where payment_key is not null;

alter table public.characters enable row level security;
alter table public.character_assets enable row level security;
alter table public.generations enable row level security;
alter table public.generation_characters enable row level security;
alter table public.job_outbox enable row level security;
alter table public.wallets enable row level security;
alter table public.credit_ledger enable row level security;
alter table public.payment_orders enable row level security;

create policy characters_select_own on public.characters for select to authenticated using ((select auth.uid()) = owner and deleted_at is null);
create policy character_assets_select_own on public.character_assets for select to authenticated using ((select auth.uid()) = owner and exists (select 1 from public.characters c where c.id = character_assets.character_id and c.owner = character_assets.owner and c.deleted_at is null));
create policy generations_select_own on public.generations for select to authenticated using ((select auth.uid()) = owner);
create policy generation_characters_select_own on public.generation_characters for select to authenticated using ((select auth.uid()) = owner);
create policy wallets_select_own on public.wallets for select to authenticated using ((select auth.uid()) = user_id);
create policy credit_ledger_select_own on public.credit_ledger for select to authenticated using ((select auth.uid()) = user_id);
create policy payment_orders_select_own on public.payment_orders for select to authenticated using ((select auth.uid()) = user_id);

revoke all on public.characters, public.character_assets, public.generations, public.generation_characters,
  public.job_outbox, public.wallets, public.credit_ledger, public.payment_orders from public, anon, authenticated;
grant select on public.characters, public.character_assets, public.generations, public.generation_characters,
  public.wallets, public.credit_ledger, public.payment_orders to authenticated;
grant all on public.characters, public.character_assets, public.generations, public.generation_characters,
  public.job_outbox, public.wallets, public.credit_ledger, public.payment_orders to service_role;

insert into storage.buckets (id, name, public) values ('refs','refs',false),('renders','renders',false),('results','results',false);

create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.wallets(user_id) values (new.id) on conflict (user_id) do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();
insert into public.wallets(user_id) select id from auth.users on conflict (user_id) do nothing;

-- 기존 실패 후 환불 호출과 호환. 베타에서는 차감 내역이 없어 일반적으로 no-op.
create function public.credit_refund(p_generation uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_user uuid; v_amount integer;
begin
  select user_id, -delta into v_user, v_amount from public.credit_ledger
    where reason = 'generation' and ref = p_generation::text limit 1;
  if v_user is null then return; end if;
  insert into public.credit_ledger(user_id, delta, reason, ref)
    values (v_user, v_amount, 'refund', p_generation::text) on conflict (reason, ref) do nothing;
  if found then update public.wallets set balance = balance + v_amount, updated_at = now() where user_id = v_user; end if;
end $$;

-- 기존 결과 및 진행 중 작업이 참조하는 이미지와 행은 보존한다.
-- enqueue와 같은 소유자 잠금으로 삭제와 신규 작업의 경합을 직렬화한다.
create function public.soft_delete_character(p_character_id uuid, p_owner uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if p_owner is null then raise exception 'INVALID_CHARACTER_OWNER'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_owner::text, 0));
  update public.characters set deleted_at = now(), updated_at = now()
    where id = p_character_id and owner = p_owner and deleted_at is null;
  return found;
end $$;

-- 베타 전용: 유료 차감 로직은 실행하지 않는다. 호출자가 서버 인증 및 소유권을 검사해야 한다.
create function public.enqueue_metered_generation(
  p_character_id uuid, p_provider text, p_pose jsonb, p_render_path text,
  p_extra_prompt text, p_idempotency_key text, p_owner uuid, p_kind text,
  p_character_ids uuid[] default null, p_figure_layout jsonb default null,
  p_unlimited boolean default false
) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_ids uuid[];
begin
  if p_owner is null or p_kind not in ('pose','concept') or p_unlimited is distinct from true
    then raise exception 'INVALID_BETA_GENERATION'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_owner::text, 0));
  if p_idempotency_key is not null then
    select id into v_id from public.generations where owner = p_owner and idempotency_key = p_idempotency_key;
    if v_id is not null then return v_id; end if;
  end if;
  if exists (select 1 from public.generations where owner = p_owner and status in ('queued','processing'))
    then raise exception 'GENERATION_IN_PROGRESS'; end if;
  v_ids := coalesce(p_character_ids, array[p_character_id]);
  if p_character_id is null or not (p_character_id = any(v_ids)) or exists (
    select 1 from unnest(v_ids) as ids(id) where ids.id is null or not exists
      (select 1 from public.characters c where c.id = ids.id and c.owner = p_owner and c.deleted_at is null)
  ) then raise exception 'INVALID_CHARACTER_OWNER'; end if;
  insert into public.generations (character_id, owner, provider, pose, render_path, extra_prompt,
    idempotency_key, status, kind, figure_layout)
  values (p_character_id, p_owner, p_provider, p_pose, p_render_path, p_extra_prompt,
    p_idempotency_key, 'queued', p_kind, p_figure_layout) returning id into v_id;
  insert into public.generation_characters (generation_id, character_id, owner, sort)
    select v_id, ids.id, p_owner, (min(ids.ord)-1)::integer
      from unnest(v_ids) with ordinality as ids(id, ord) group by ids.id;
  insert into public.job_outbox (generation_id, payload)
    values (v_id, pg_catalog.jsonb_build_object('generationId', v_id));
  return v_id;
end $$;

revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.credit_refund(uuid) from public, anon, authenticated;
revoke all on function public.soft_delete_character(uuid,uuid) from public, anon, authenticated;
revoke all on function public.enqueue_metered_generation(uuid,text,jsonb,text,text,text,uuid,text,uuid[],jsonb,boolean) from public, anon, authenticated;
grant execute on function public.credit_refund(uuid) to service_role;
grant execute on function public.soft_delete_character(uuid,uuid) to service_role;
grant execute on function public.enqueue_metered_generation(uuid,text,jsonb,text,text,text,uuid,text,uuid[],jsonb,boolean) to service_role;
commit;
