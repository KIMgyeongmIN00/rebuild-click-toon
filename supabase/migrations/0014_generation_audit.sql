-- Provider metering belongs to a separate, service-only audit surface. Never store
-- API keys, user prompts, presigned URLs or raw provider responses here.
create table if not exists public.generation_provider_audit (
  id uuid primary key default gen_random_uuid(),
  -- Intentionally no FK: deleting a user's generation must not erase billing audit history.
  generation_id uuid not null unique,
  provider text not null check (provider in ('openai', 'google')),
  model text not null,
  provider_request_id text,
  duration_ms integer check (duration_ms is null or duration_ms >= 0),
  input_text_tokens bigint check (input_text_tokens is null or input_text_tokens >= 0),
  input_image_tokens bigint check (input_image_tokens is null or input_image_tokens >= 0),
  output_text_tokens bigint check (output_text_tokens is null or output_text_tokens >= 0),
  output_image_tokens bigint check (output_image_tokens is null or output_image_tokens >= 0),
  total_tokens bigint check (total_tokens is null or total_tokens >= 0),
  created_at timestamptz not null default now()
);

create index if not exists generation_provider_audit_generation_idx
  on public.generation_provider_audit (generation_id, created_at desc);
alter table public.generation_provider_audit enable row level security;
revoke all on public.generation_provider_audit from public, anon, authenticated;
grant select, insert on public.generation_provider_audit to service_role;
