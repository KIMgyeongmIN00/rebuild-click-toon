begin;

do $$
declare
  summary_function text := 'public.ai_call_usage_summary(timestamptz,timestamptz)';
  start_at timestamptz := '2100-01-01 00:00:00+00';
  end_at timestamptz := '2100-01-02 00:00:00+00';
  trace uuid := pg_catalog.gen_random_uuid();
  image_attempt uuid := pg_catalog.gen_random_uuid();
  fixture_model text := 'ai-tracking-fixture-' || trace::text;
  generation_summary record;
  embedding_summary record;
begin
  if not (select relrowsecurity from pg_class where oid = 'public.ai_call_events'::regclass)
    or has_table_privilege('anon', 'public.ai_call_events', 'select, insert, update, delete')
    or has_table_privilege('authenticated', 'public.ai_call_events', 'select, insert, update, delete')
    or has_table_privilege('service_role', 'public.ai_call_events', 'update, delete, truncate')
    or not has_table_privilege('service_role', 'public.ai_call_events', 'select')
    or not has_table_privilege('service_role', 'public.ai_call_events', 'insert')
    or has_function_privilege('anon', summary_function, 'execute')
    or has_function_privilege('authenticated', summary_function, 'execute')
    or not has_function_privilege('service_role', summary_function, 'execute') then
    raise exception 'ai_call_events privileges are incorrect';
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.ai_call_events'::regclass
      and confrelid = 'public.generations'::regclass
      and contype = 'f' and confdeltype = 'n'
  ) then
    raise exception 'ai_call_events must detach its generation link on deletion';
  end if;

  set local role service_role;
  insert into public.ai_call_events
    (id, trace_id, operation, provider, model, status, occurred_at, duration_ms,
     input_tokens, output_tokens, total_tokens, cost_usd, rate_version, input_meta, output_meta)
  values
    (image_attempt, trace, 'image_generation', 'openai', fixture_model, 'ok',
     start_at, 101, 800, 100, 900, 0.009, 'fixture', '{"images":[{"role":"render","bytes":100}]}', '{"imageCount":1}'),
    (pg_catalog.gen_random_uuid(), trace, 'image_generation', 'openai', fixture_model, 'error',
     start_at + interval '3 seconds', 44, null, null, null, null, null, '{}', '{}'),
    (pg_catalog.gen_random_uuid(), trace, 'rag_query_embedding', 'openai', fixture_model, 'ok',
     start_at + interval '1 second', 32, 1, 0, 1, 0.000000020000, 'fixture', '{}', '{}'),
    (pg_catalog.gen_random_uuid(), trace, 'image_generation', 'openai', fixture_model, 'ok',
     end_at, 11, 1, 1, 2, 0.001, 'fixture', '{}', '{}'),
    (pg_catalog.gen_random_uuid(), trace, 'scene_analysis', 'openai', fixture_model, 'error',
     start_at + interval '2 seconds', 11, null, null, null, null, null, '{}', '{}');

  -- A retransmitted DB write must never create or reprice an existing attempt.
  insert into public.ai_call_events (id, trace_id, operation, provider, model, status, occurred_at, duration_ms)
  values (image_attempt, trace, 'image_generation', 'openai', fixture_model, 'error', start_at, 1)
  on conflict (id) do nothing;

  select * into strict generation_summary
  from public.ai_call_usage_summary(start_at, end_at)
  where operation = 'image_generation' and model = fixture_model;

  if (generation_summary.calls, generation_summary.succeeded, generation_summary.failed,
      generation_summary.known_usage_calls, generation_summary.known_cost_calls, generation_summary.unknown_cost_calls,
      generation_summary.input_tokens, generation_summary.output_tokens, generation_summary.total_tokens,
      generation_summary.cost_usd)
     is distinct from (2::bigint, 1::bigint, 1::bigint, 1::bigint, 1::bigint, 1::bigint,
      800::bigint, 100::bigint, 900::bigint, 0.009::numeric) then
    raise exception 'ai_call_usage_summary did not exclude boundary rows or count failures and known values correctly';
  end if;

  select * into strict embedding_summary
  from public.ai_call_usage_summary(start_at, end_at)
  where operation = 'rag_query_embedding' and model = fixture_model;

  if embedding_summary.cost_usd is distinct from 0.00000002::numeric
    or embedding_summary.calls <> 1
    or not exists (
      select 1 from public.ai_call_usage_summary(start_at, end_at)
      where operation = 'scene_analysis' and model = fixture_model
        and cost_usd is null and total_tokens is null and unknown_cost_calls = 1
    ) then
    raise exception 'ai_call_usage_summary lost small embedding costs or treated unknown usage as zero';
  end if;

  begin
    insert into public.ai_call_events (id, trace_id, operation, provider, model, status, duration_ms, input_meta)
    values (pg_catalog.gen_random_uuid(), trace, 'scene_analysis', 'openai', fixture_model, 'ok', 1, '[]');
    raise exception 'ai_call_events must reject non-object metadata';
  exception when check_violation then
    null;
  end;

  begin
    insert into public.ai_call_events (id, trace_id, operation, provider, model, status, duration_ms, output_meta)
    values (pg_catalog.gen_random_uuid(), trace, 'scene_analysis', 'openai', fixture_model, 'ok', 1,
      jsonb_build_object('oversized', repeat('x', 8192)));
    raise exception 'ai_call_events must reject oversized metadata';
  exception when check_violation then
    null;
  end;

  reset role;
end $$;

select 'VERIFY_OK';
rollback;
