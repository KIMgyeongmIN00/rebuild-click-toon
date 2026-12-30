-- Rating follow-up in the workshop: why a result was disappointing, where it was rated, and
-- whether the small rating popup was offered. Additive; needs 0021. The app works without it
-- (ratings are saved as before, no popup, no reasons).
begin;

alter table public.result_feedback
  add column if not exists reason text check (reason in ('pose', 'character', 'hands_face', 'style', 'other')),
  add column if not exists surface text check (surface in ('popup', 'toolbar', 'works')),
  add column if not exists prompted_at timestamptz;
-- A reason counts only while the rating is 'bad'. No constraint: the older app changes the rating alone.

-- {state, reason}: `state` is what get_generation_feedback answers.
create or replace function public.get_generation_feedback_detail(p_owner uuid, p_generation uuid)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'state', public.get_generation_feedback(p_owner, p_generation),
    'reason', (select f.reason from public.result_feedback f where f.generation_id = p_generation and f.owner = p_owner and f.rating = 'bad'));
$$;

create or replace function public.set_generation_feedback_detail(
  p_owner uuid, p_generation uuid, p_rating text, p_reason text, p_surface text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_state text;
begin
  if p_reason is not null and (p_rating is distinct from 'bad' or p_reason not in ('pose', 'character', 'hands_face', 'style', 'other')) then
    raise exception 'INVALID_REASON';
  end if;
  if p_surface is null or p_surface not in ('popup', 'toolbar', 'works') then raise exception 'INVALID_SURFACE'; end if;
  v_state := public.set_generation_feedback(p_owner, p_generation, p_rating);
  if v_state in ('not_found', 'not_eligible') then return pg_catalog.jsonb_build_object('state', v_state, 'reason', null); end if;
  update public.result_feedback f
  set reason = p_reason, surface = case when p_rating is null then null else p_surface end
  where f.generation_id = p_generation and f.owner = p_owner;
  return pg_catalog.jsonb_build_object('state', v_state, 'reason', p_reason);
end $$;

-- Should the popup ask about this result? True at most once per result, only for the member's
-- newest finished, still unrated pose result, and only when `p_every` results have finished
-- since the last time it asked. So with 2 or more it never asks twice in a row.
-- Null: missing or someone else's.
create or replace function public.offer_generation_feedback(p_owner uuid, p_generation uuid, p_every integer)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_state text := public.feedback_generation_owner(p_owner, p_generation); v_last timestamptz; v_newest uuid; v_since integer;
begin
  if p_owner is null or p_every is null or p_every < 1 then raise exception 'INVALID_OFFER'; end if;
  if v_state = 'not_found' then return null; end if;
  if v_state <> 'eligible' then return false; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('feedback-offer:' || p_owner::text, 0));
  if exists (select 1 from public.result_feedback f
    where f.generation_id = p_generation and (f.prompted_at is not null or f.rating is not null)) then return false; end if;
  select g.id into v_newest from public.generations g
  where g.owner = p_owner and g.status = 'done' and g.kind = 'pose' and g.model is distinct from 'demo'
  order by g.created_at desc, g.id desc limit 1;
  if v_newest is distinct from p_generation then return false; end if;
  select max(g.created_at) into v_last from public.result_feedback f
  join public.generations g on g.id = f.generation_id
  where f.owner = p_owner and f.prompted_at is not null;
  select count(*) into v_since from public.generations g
  where g.owner = p_owner and g.status = 'done' and g.kind = 'pose' and g.model is distinct from 'demo'
    and (v_last is null or g.created_at > v_last);
  if v_since < p_every then return false; end if;
  insert into public.result_feedback as f (owner, target, generation_id, rag_source, prompted_at)
  values (p_owner, 'generation', p_generation, 'none', pg_catalog.now())
  on conflict (generation_id) do update set prompted_at = excluded.prompted_at;
  return true;
end $$;

-- Admin: pose results created in the period. No member data.
create or replace function public.result_feedback_reason_summary(p_from timestamptz, p_to timestamptz)
returns jsonb
language sql stable security definer set search_path = '' as $$
  with f as (select * from public.result_feedback
    where target = 'generation' and created_at >= p_from and created_at < p_to)
  select pg_catalog.jsonb_build_object(
    'reasons', coalesce((select pg_catalog.jsonb_object_agg(r.reason, r.n)
      from (select coalesce(reason, 'none') as reason, count(*) as n from f where rating = 'bad' group by 1) r), '{}'::jsonb),
    'surfaces', coalesce((select pg_catalog.jsonb_object_agg(s.surface, s.n)
      from (select surface, count(*) as n from f where surface is not null group by 1) s), '{}'::jsonb),
    'prompted', (select count(*) from f where prompted_at is not null),
    'answered', (select count(*) from f where prompted_at is not null and rating is not null));
$$;

revoke all on function public.get_generation_feedback_detail(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function public.set_generation_feedback_detail(uuid, uuid, text, text, text) from public, anon, authenticated, service_role;
revoke all on function public.offer_generation_feedback(uuid, uuid, integer) from public, anon, authenticated, service_role;
revoke all on function public.result_feedback_reason_summary(timestamptz, timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.get_generation_feedback_detail(uuid, uuid) to service_role;
grant execute on function public.set_generation_feedback_detail(uuid, uuid, text, text, text) to service_role;
grant execute on function public.offer_generation_feedback(uuid, uuid, integer) to service_role;
grant execute on function public.result_feedback_reason_summary(timestamptz, timestamptz) to service_role;

commit;
