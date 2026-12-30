-- Satisfaction survey for the whole service: when to ask, the answers, and the admin summary.
-- Additive; needs only generations. The app works without it (nothing is asked, sending says "later").
begin;

create table if not exists public.service_surveys (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  -- home: the card that opened by itself; menu: "의견 보내기".
  opened_from text not null check (opened_from in ('home', 'menu')),
  score smallint not null check (score between 1 and 5),
  reasons text[] not null default '{}' check (reasons <@ array['quality', 'difficult', 'speed', 'missing_feature', 'free_count', 'other']),
  other_reason text check (char_length(other_reason) <= 200),
  opinion text check (char_length(opinion) <= 500),
  -- Counted by the database, not sent by the browser.
  works_made integer not null,
  days_since_signup integer not null,
  device text not null check (device in ('pc', 'mobile')),
  created_at timestamptz not null default now()
);
create index if not exists service_surveys_user_idx on public.service_surveys(user_id, created_at desc);
create index if not exists service_surveys_created_idx on public.service_surveys(created_at desc);

-- One row per member who was asked. `closed` starts over once they answer.
create table if not exists public.service_survey_prompts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  shown integer not null default 0,
  closed integer not null default 0,
  last_shown_at timestamptz,
  last_closed_at timestamptz,
  answered_at timestamptz
);
alter table public.service_surveys enable row level security;
alter table public.service_survey_prompts enable row level security;
revoke all on table public.service_surveys, public.service_survey_prompts from public, anon, authenticated, service_role;
grant select on table public.service_surveys, public.service_survey_prompts to service_role;

create or replace function public.service_survey_works(p_owner uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::integer from public.generations g
  where g.owner = p_owner and g.status = 'done' and g.kind = 'pose' and g.model is distinct from 'demo';
$$;

-- Should the home ask now? True from the 5th finished picture, again 7 days after it was last shown,
-- never after two closes, and not for 90 days after an answer. Remembers that it asked.
create or replace function public.offer_service_survey(p_owner uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare p public.service_survey_prompts;
begin
  if p_owner is null then raise exception 'INVALID_OFFER'; end if;
  if public.service_survey_works(p_owner) < 5 then return false; end if;
  insert into public.service_survey_prompts(user_id) values (p_owner) on conflict do nothing;
  select * into p from public.service_survey_prompts where user_id = p_owner for update;
  if p.closed >= 2 or p.last_shown_at > pg_catalog.now() - interval '7 days'
    or p.last_closed_at > pg_catalog.now() - interval '7 days'
    or p.answered_at > pg_catalog.now() - interval '90 days' then return false; end if;
  update public.service_survey_prompts set shown = shown + 1, last_shown_at = pg_catalog.now() where user_id = p_owner;
  return true;
end $$;

-- "나중에 할게요" or the close button. Counts once per showing.
create or replace function public.close_service_survey(p_owner uuid) returns void
language sql security definer set search_path = '' as $$
  update public.service_survey_prompts set closed = closed + 1, last_closed_at = pg_catalog.now()
  where user_id = p_owner and last_shown_at is not null
    and (last_closed_at is null or last_closed_at < last_shown_at) and (answered_at is null or answered_at < last_shown_at);
$$;

-- False: five answers in a day already.
create or replace function public.submit_service_survey(
  p_owner uuid, p_from text, p_score integer, p_reasons text[], p_other text, p_opinion text, p_device text
) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_days integer;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('service-survey:' || p_owner::text, 0));
  if (select count(*) from public.service_surveys s where s.user_id = p_owner and s.created_at > pg_catalog.now() - interval '1 day') >= 5 then return false; end if;
  select greatest(0, floor(extract(epoch from pg_catalog.now() - coalesce(u.created_at, pg_catalog.now())) / 86400))::integer
  into v_days from auth.users u where u.id = p_owner;
  insert into public.service_surveys(user_id, opened_from, score, reasons, other_reason, opinion, works_made, days_since_signup, device)
  values (p_owner, p_from, p_score, coalesce(p_reasons, '{}'), nullif(btrim(p_other), ''), nullif(btrim(p_opinion), ''),
    public.service_survey_works(p_owner), coalesce(v_days, 0), p_device);
  insert into public.service_survey_prompts(user_id, answered_at) values (p_owner, pg_catalog.now())
  on conflict (user_id) do update set answered_at = excluded.answered_at, closed = 0;
  return true;
end $$;

-- Admin: answers in the period, and how often the card was shown and closed so far. No member ids.
create or replace function public.service_survey_summary(p_from timestamptz, p_to timestamptz) returns jsonb
language sql stable security definer set search_path = '' as $$
  with s as (select * from public.service_surveys where created_at >= p_from and created_at < p_to)
  select pg_catalog.jsonb_build_object(
    'answers', (select count(*) from s),
    'average', (select round(avg(score), 2) from s),
    'scores', coalesce((select pg_catalog.jsonb_object_agg(x.score, x.n) from (select score, count(*) n from s group by 1) x), '{}'::jsonb),
    'reasons', coalesce((select pg_catalog.jsonb_object_agg(x.reason, x.n) from (select r.reason, count(*) n from s, unnest(s.reasons) r(reason) group by 1) x), '{}'::jsonb),
    'devices', coalesce((select pg_catalog.jsonb_object_agg(x.device, x.n) from (select device, count(*) n from s group by 1) x), '{}'::jsonb),
    'shown', (select coalesce(sum(shown), 0) from public.service_survey_prompts),
    'closed', (select count(*) from public.service_survey_prompts where last_closed_at is not null),
    'opinions', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('score', x.score, 'other', x.other_reason, 'opinion', x.opinion,
        'works', x.works_made, 'days', x.days_since_signup, 'at', x.created_at) order by x.created_at desc)
      from (select * from s where opinion is not null or other_reason is not null order by created_at desc limit 50) x), '[]'::jsonb));
$$;

revoke all on function public.service_survey_works(uuid) from public, anon, authenticated, service_role;
revoke all on function public.offer_service_survey(uuid) from public, anon, authenticated, service_role;
revoke all on function public.close_service_survey(uuid) from public, anon, authenticated, service_role;
revoke all on function public.submit_service_survey(uuid, text, integer, text[], text, text, text) from public, anon, authenticated, service_role;
revoke all on function public.service_survey_summary(timestamptz, timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.offer_service_survey(uuid) to service_role;
grant execute on function public.close_service_survey(uuid) to service_role;
grant execute on function public.submit_service_survey(uuid, text, integer, text[], text, text, text) to service_role;
grant execute on function public.service_survey_summary(timestamptz, timestamptz) to service_role;

commit;
