-- 로컬 초안: 가입자당 포즈·컨셉 합산 진행 중 생성 1건.
-- 원격 DB 적용 전 별도 격리 DB에서 권한·동시성·기존 작업을 검증한다.
create or replace function public.enqueue_metered_generation(
  p_character_id uuid, p_provider text, p_pose jsonb, p_render_path text,
  p_extra_prompt text, p_idempotency_key text, p_owner uuid, p_kind text,
  p_character_ids uuid[] default null, p_figure_layout jsonb default null,
  p_unlimited boolean default false
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_used integer; v_limit integer; v_cost integer := 0;
begin
  if p_owner is null or p_kind not in ('pose', 'concept') then raise exception 'INVALID_GENERATION'; end if;
  -- 사용자 단위 잠금을 획득하고 검사와 삽입을 같은 트랜잭션에서 수행한다.
  perform pg_advisory_xact_lock(hashtextextended(p_owner::text, 0));
  if p_idempotency_key is not null then
    select id into v_id from public.generations where idempotency_key = p_idempotency_key and owner = p_owner;
    if v_id is not null then return v_id; end if;
  end if;
  -- 동일 멱등 요청은 위에서 기존 ID를 반환하고, 다른 요청은 완료/실패까지 대기한다.
  if exists (select 1 from public.generations where owner = p_owner and status in ('queued', 'processing')) then
    raise exception 'GENERATION_IN_PROGRESS';
  end if;
  if not p_unlimited then
    v_limit := case when p_kind = 'pose' then 2 else 1 end;
    select count(*) into v_used from public.generations where owner = p_owner and kind = p_kind and status <> 'failed';
    if v_used >= v_limit then v_cost := 1; end if;
  end if;
  return public.enqueue_generation(p_character_id, p_provider, p_pose, p_render_path,
    p_extra_prompt, p_idempotency_key, p_owner, v_cost, p_kind, p_character_ids, p_figure_layout);
end; $$;
revoke execute on function public.enqueue_metered_generation(uuid,text,jsonb,text,text,text,uuid,text,uuid[],jsonb,boolean) from public, anon, authenticated;
grant execute on function public.enqueue_metered_generation(uuid,text,jsonb,text,text,text,uuid,text,uuid[],jsonb,boolean) to service_role;
