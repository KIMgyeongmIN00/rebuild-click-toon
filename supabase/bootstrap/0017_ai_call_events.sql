-- A durable, service-only ledger. One row describes one provider attempt.
create table public.ai_call_events (
  id uuid primary key,
  trace_id uuid not null,
  generation_id uuid references public.generations(id) on delete set null,
  operation text not null check (operation ~ '^[a-z][a-z0-9_]{0,63}$'),
  provider text not null check (provider ~ '^[a-z][a-z0-9_]{0,31}$'),
  model text not null check (char_length(model) between 1 and 200),
  status text not null check (status in ('ok', 'error')),
  occurred_at timestamptz not null default now(),
  duration_ms integer not null check (duration_ms >= 0),
  provider_request_id text check (char_length(provider_request_id) between 1 and 200),
  input_tokens bigint check (input_tokens >= 0),
  output_tokens bigint check (output_tokens >= 0),
  cached_input_tokens bigint check (cached_input_tokens >= 0),
  cache_write_input_tokens bigint check (cache_write_input_tokens >= 0),
  reasoning_tokens bigint check (reasoning_tokens >= 0),
  input_text_tokens bigint check (input_text_tokens >= 0),
  input_image_tokens bigint check (input_image_tokens >= 0),
  output_text_tokens bigint check (output_text_tokens >= 0),
  output_image_tokens bigint check (output_image_tokens >= 0),
  total_tokens bigint check (total_tokens >= 0),
  cost_usd numeric(20,12) check (cost_usd >= 0 and cost_usd <> 'NaN'::numeric),
  rate_version text check (char_length(rate_version) between 1 and 100),
  input_meta jsonb not null default '{}'::jsonb
    check (jsonb_typeof(input_meta) = 'object' and octet_length(input_meta::text) <= 8192),
  output_meta jsonb not null default '{}'::jsonb
    check (jsonb_typeof(output_meta) = 'object' and octet_length(output_meta::text) <= 8192),
  error_code text check (error_code ~ '^[a-z0-9_]{1,80}$'),
  check (cost_usd is null or rate_version is not null),
  check (status = 'error' or error_code is null)
);

create index ai_call_events_by_time on public.ai_call_events (occurred_at desc, id desc);
create index ai_call_events_by_trace on public.ai_call_events (trace_id, occurred_at, id);
create index ai_call_events_by_generation on public.ai_call_events (generation_id, occurred_at, id)
  where generation_id is not null;

alter table public.ai_call_events enable row level security;
revoke all on table public.ai_call_events from public, anon, authenticated, service_role;
grant select, insert on table public.ai_call_events to service_role;

create function public.ai_call_usage_summary(p_from timestamptz, p_to timestamptz)
returns table (
  operation text,
  provider text,
  model text,
  calls bigint,
  succeeded bigint,
  failed bigint,
  known_usage_calls bigint,
  known_cost_calls bigint,
  unknown_cost_calls bigint,
  input_tokens bigint,
  output_tokens bigint,
  total_tokens bigint,
  cost_usd numeric
)
language sql stable security definer set search_path = '' as $$
  select
    e.operation,
    e.provider,
    e.model,
    count(*),
    count(*) filter (where e.status = 'ok'),
    count(*) filter (where e.status = 'error'),
    count(*) filter (where coalesce(e.total_tokens, e.input_tokens, e.output_tokens,
      e.input_text_tokens, e.input_image_tokens, e.output_text_tokens, e.output_image_tokens,
      e.cached_input_tokens, e.cache_write_input_tokens, e.reasoning_tokens) is not null),
    count(e.cost_usd),
    count(*) filter (where e.cost_usd is null),
    sum(e.input_tokens)::bigint,
    sum(e.output_tokens)::bigint,
    sum(e.total_tokens)::bigint,
    sum(e.cost_usd)
  from public.ai_call_events e
  where e.occurred_at >= p_from and e.occurred_at < p_to
  group by e.operation, e.provider, e.model
  order by e.operation, e.provider, e.model;
$$;

revoke all on function public.ai_call_usage_summary(timestamptz, timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.ai_call_usage_summary(timestamptz, timestamptz) to service_role;
