-- Token usage of "사진에서 자세 가져오기" (2026-11-27), for cost tracking like
-- generation_provider_audit. One row per analysis: the observe call and the estimate call.
-- No image, prompt or answer is stored. The owner link is dropped when the account is deleted
-- so the cost history stays without personal data. Written only by the service role.

create table if not exists public.reference_pose_usage (
  id uuid primary key default gen_random_uuid(),
  owner uuid references auth.users(id) on delete set null,
  model text not null check (length(model) between 1 and 200),
  outcome text not null check (outcome in ('ok', 'no_person', 'no_pose', 'error')),
  people integer check (people is null or people >= 0),
  duration_ms integer check (duration_ms is null or duration_ms >= 0),
  observe_request_id text check (observe_request_id is null or length(observe_request_id) <= 200),
  observe_input_tokens bigint check (observe_input_tokens is null or observe_input_tokens >= 0),
  observe_cached_tokens bigint check (observe_cached_tokens is null or observe_cached_tokens >= 0),
  observe_output_tokens bigint check (observe_output_tokens is null or observe_output_tokens >= 0),
  observe_reasoning_tokens bigint check (observe_reasoning_tokens is null or observe_reasoning_tokens >= 0),
  estimate_request_id text check (estimate_request_id is null or length(estimate_request_id) <= 200),
  estimate_input_tokens bigint check (estimate_input_tokens is null or estimate_input_tokens >= 0),
  estimate_cached_tokens bigint check (estimate_cached_tokens is null or estimate_cached_tokens >= 0),
  estimate_output_tokens bigint check (estimate_output_tokens is null or estimate_output_tokens >= 0),
  estimate_reasoning_tokens bigint check (estimate_reasoning_tokens is null or estimate_reasoning_tokens >= 0),
  created_at timestamptz not null default now()
);
create index if not exists reference_pose_usage_created_idx on public.reference_pose_usage (created_at desc);
create index if not exists reference_pose_usage_owner_idx on public.reference_pose_usage (owner, created_at desc);

alter table public.reference_pose_usage enable row level security;
revoke all on public.reference_pose_usage from anon, authenticated;
grant select, insert on public.reference_pose_usage to service_role;
