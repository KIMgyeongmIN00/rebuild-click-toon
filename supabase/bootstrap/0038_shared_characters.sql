-- Characters stand on their own: `owner` is the member who made one, and other members may use it
-- while its maker shares it. Everything starts private, so applying this alone changes nothing
-- members see.
--   * Using a character = its maker, or a member who saved it while it is shared.
--   * Editing, deleting, sharing and drawing its pictures stay with the maker.
--   * When the maker stops sharing, deletes it or leaves, it cannot be used for new pictures.
--     Finished works of others stay, and so do the character row and its pictures they refer to.
-- Requires 0016, 0026, 0031 and 0036. The app works before and after this.
begin;

do $guard$
begin
  if to_regclass('public.drawing_styles') is null then raise exception 'Apply 0036 first'; end if;
  if to_regprocedure('public.current_service_policy()') is null then raise exception 'Apply 0031 first'; end if;
end $guard$;

alter table public.characters add column visibility text not null default 'private' check (visibility in ('private', 'shared'));
-- When the maker last confirmed the right to share it.
alter table public.characters add column share_confirmed_at timestamptz;
-- Empty only for a character whose maker left while others' works refer to it.
alter table public.characters alter column owner drop not null;
alter table public.characters add column former_user_id uuid;
alter table public.characters add constraint characters_ownerless_closed
  check (owner is not null or (visibility = 'private' and deleted_at is not null));
create index characters_former_user_idx on public.characters(former_user_id) where former_user_id is not null;
alter table public.character_assets alter column owner drop not null;

-- A work belongs to who made the work, not to who made the character.
alter table public.character_assets drop constraint character_assets_character_id_owner_fkey,
  add constraint character_assets_character_id_fkey foreign key (character_id) references public.characters(id) on delete cascade;
alter table public.generations drop constraint generations_character_id_owner_fkey,
  add constraint generations_character_id_fkey foreign key (character_id) references public.characters(id) deferrable initially deferred;
alter table public.generation_characters drop constraint generation_characters_character_id_owner_fkey,
  add constraint generation_characters_character_id_fkey foreign key (character_id) references public.characters(id) deferrable initially deferred;

create table public.character_saves (
  user_id uuid not null references auth.users(id) on delete cascade,
  character_id uuid not null references public.characters(id) on delete cascade,
  created_at timestamptz not null default pg_catalog.now(),
  primary key (user_id, character_id)
);
create index character_saves_character_idx on public.character_saves(character_id);
alter table public.character_saves enable row level security;
revoke all on table public.character_saves from public, anon, authenticated, service_role;
grant select on table public.character_saves to service_role;

-- The one rule for using a character.
create function public.can_use_character(p_character_id uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.characters c where c.id = p_character_id and c.deleted_at is null
    and (c.owner = p_user or (c.visibility = 'shared' and exists (
      select 1 from public.character_saves s where s.character_id = c.id and s.user_id = p_user))));
$$;

-- Other members' characters among p_ids that p_user may use now.
create function public.shared_characters_for(p_user uuid, p_ids uuid[])
returns table (id uuid, name text, ref_path text, meta jsonb)
language sql stable security definer set search_path = '' as $$
  select c.id, c.name, c.ref_path, c.meta from public.characters c
  where c.id = any (p_ids) and c.owner <> p_user and public.can_use_character(c.id, p_user);
$$;

create function public.set_character_visibility(p_character_id uuid, p_owner uuid, p_visibility text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if p_visibility is null or p_visibility not in ('private', 'shared') then raise exception 'INVALID_VISIBILITY'; end if;
  -- A path ending in /pending has no picture yet (lib/characters/concept-job.ts).
  if p_visibility = 'shared' and exists (select 1 from public.characters
      where id = p_character_id and owner = p_owner and ref_path like '%/pending') then raise exception 'CHARACTER_NOT_READY'; end if;
  update public.characters set visibility = p_visibility, updated_at = pg_catalog.now(),
      share_confirmed_at = case when p_visibility = 'shared' then pg_catalog.now() else share_confirmed_at end
    where id = p_character_id and owner = p_owner and deleted_at is null;
  return found;
end $$;

-- False when it is not shared, is gone or is the member's own.
create function public.save_shared_character(p_character_id uuid, p_user uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.characters where id = p_character_id and visibility = 'shared'
    and deleted_at is null and owner <> p_user for share;
  if not found then return false; end if;
  insert into public.character_saves(user_id, character_id) values (p_user, p_character_id) on conflict do nothing;
  return true;
end $$;
create function public.unsave_character(p_character_id uuid, p_user uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.character_saves where character_id = p_character_id and user_id = p_user;
  return found;
end $$;

revoke all on function public.can_use_character(uuid, uuid) from public, anon, authenticated;
revoke all on function public.shared_characters_for(uuid, uuid[]) from public, anon, authenticated;
revoke all on function public.set_character_visibility(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.save_shared_character(uuid, uuid) from public, anon, authenticated;
revoke all on function public.unsave_character(uuid, uuid) from public, anon, authenticated;
grant execute on function public.can_use_character(uuid, uuid) to service_role;
grant execute on function public.shared_characters_for(uuid, uuid[]) to service_role;
grant execute on function public.set_character_visibility(uuid, uuid, text) to service_role;
grant execute on function public.save_shared_character(uuid, uuid) to service_role;
grant execute on function public.unsave_character(uuid, uuid) to service_role;

-- Same as 0002 with the new rule. A retry compares this with the first request, so it also stops
-- (RETRY_INPUT_CHANGED) once the character may no longer be used.
create or replace function public.generation_character_snapshot(p_owner uuid, p_ids uuid[])
returns jsonb language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'id', c.id, 'name', c.name, 'ref_path', c.ref_path, 'meta', c.meta, 'deleted_at', c.deleted_at
  ) order by x.ord)
  from pg_catalog.unnest(p_ids) with ordinality as x(id, ord)
  join public.characters c on c.id = x.id
  where public.can_use_character(c.id, p_owner);
$$;

-- Change only the ownership conditions inside the two enqueue functions (0029, changed by 0031);
-- stop if they are not as expected. The row lock now also covers other members' characters.
do $access$
declare item record; definition text;
begin
  for item in select * from (values
    ('public.enqueue_metered_generation(uuid,text,jsonb,text,text,text,uuid,text,uuid[],jsonb,boolean)',
      'from public.characters where owner = p_owner and id = any(v_ids)', 'from public.characters where id = any(v_ids)'),
    ('public.enqueue_metered_generation(uuid,text,jsonb,text,text,text,uuid,text,uuid[],jsonb,boolean)',
      'c.id = ids.id and c.owner = p_owner and c.deleted_at is null',
      'c.id = ids.id and public.can_use_character(c.id, p_owner) and (p_kind = ''pose'' or c.owner = p_owner)'),
    ('public.enqueue_quality_retry(uuid,uuid,text)',
      'from public.characters where owner = p_owner and id = any(v_ids)', 'from public.characters where id = any(v_ids)')
  ) as t(signature, old_text, new_text) loop
    definition := pg_catalog.pg_get_functiondef(item.signature::regprocedure);
    if (pg_catalog.length(definition) - pg_catalog.length(pg_catalog.replace(definition, item.old_text, ''))) <> pg_catalog.length(item.old_text) then
      raise exception 'Unexpected definition of %; migration not applied', item.signature;
    end if;
    execute pg_catalog.replace(definition, item.old_text, item.new_text);
  end loop;
end $access$;

-- 0036's function with one more case: shared characters the member saved.
create or replace function public.image_owner_can_read(p_bucket text, p_path text, p_owner uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case p_bucket
    when 'refs' then exists (
      select 1 from public.characters c
      where c.owner = p_owner and c.deleted_at is null and (c.ref_path = p_path or c.thumb_path = p_path)
      union all
      select 1 from public.character_assets a
      join public.characters c on c.id = a.character_id and c.owner = a.owner
      where a.owner = p_owner and c.deleted_at is null and a.path = p_path
      union all
      select 1 from public.drawing_styles s where s.owner = p_owner and p_path = any (s.paths)
      union all
      select 1 from public.character_saves s join public.characters c on c.id = s.character_id
      where s.user_id = p_owner and public.can_use_character(c.id, p_owner)
        and (c.ref_path = p_path or c.thumb_path = p_path
          or exists (select 1 from public.character_assets a where a.character_id = c.id and a.path = p_path))
    )
    when 'results' then exists (
      select 1 from public.generations g
      where g.owner = p_owner and g.status = 'done' and g.result_path is not null
        and (g.result_path = p_path or p_path = g.owner::text || '/' || g.id::text || '.thumb.webp')
    )
    when 'pose-thumbs' then exists (
      select 1 from public.saved_poses s where s.owner = p_owner and s.deleted_at is null and s.thumb_path = p_path
    )
    else false
  end;
$$;

-- 0026's function, except for characters that other members' works refer to: they lose their owner
-- and close, and their pictures stay. Files of the leaving member's own works still go one by one.
-- Deleting such a member in the Supabase dashboard instead fails, because works still refer to them.
create or replace function public.delete_account_v2(p_owner uuid, p_accept_loss boolean)
returns text
language plpgsql security definer set search_path = '' as $$
declare v_kept uuid[];
begin
  perform 1 from auth.users where id = p_owner for update;
  if not found then return 'missing'; end if;

  if not coalesce(p_accept_loss, false) and public.active_paid_order(p_owner) is not null then
    return 'active_pass';
  end if;

  -- Waits for requests now using these characters; later ones wait here and are then refused.
  perform 1 from public.characters where owner = p_owner order by id for update;
  select coalesce(pg_catalog.array_agg(c.id), '{}') into v_kept from public.characters c
    where c.owner = p_owner and exists (
      select 1 from public.generation_characters gc where gc.character_id = c.id and gc.owner <> p_owner);

  with reference_paths as (
    select c.ref_path as path from public.characters c where c.owner = p_owner and c.id <> all (v_kept)
    union all
    select c.thumb_path from public.characters c where c.owner = p_owner and c.id <> all (v_kept)
    union all
    select a.path from public.character_assets a where a.owner = p_owner and a.character_id <> all (v_kept)
  ), cleanup(bucket, object_path, is_folder) as (
    select 'refs', r.path, false from reference_paths r
    union all
    select 'refs', split_part(r.path, '/', 1), true from reference_paths r where strpos(r.path, '/') > 1
    union all
    select 'results', g.result_path, false from public.generations g where g.owner = p_owner
    union all
    select 'renders', g.render_path, false from public.generations g where g.owner = p_owner
    union all
    select 'pose-thumbs', s.thumb_path, false from public.saved_poses s where s.owner = p_owner
    union all
    select 'avatars', c.avatar_path, false from public.creator_profiles c where c.user_id = p_owner
    union all
    select 'avatars', c.public_id, true from public.creator_profiles c where c.user_id = p_owner
    union all
    select b.bucket, c.id::text, true
      from public.characters c cross join (values ('renders'), ('results')) b(bucket)
      where c.owner = p_owner and c.id <> all (v_kept)
    union all
    select b.bucket, p_owner::text, true from (values ('renders'), ('results'), ('pose-thumbs')) b(bucket)
  )
  insert into public.account_object_cleanup(bucket, object_path, is_folder, run_after)
    select c.bucket, c.object_path, c.is_folder, pg_catalog.clock_timestamp() + interval '20 minutes'
    from cleanup c
    where c.object_path <> ''
    on conflict (bucket, object_path, is_folder) do nothing;

  insert into public.withdrawn_accounts(user_id, public_id, nickname, profile_created_at, plan_id, plan_period_end, paid_balance)
    select p_owner, c.public_id, c.nickname, c.created_at, up.plan_id, up.current_period_end, coalesce(w.balance, 0)
    from (select p_owner as id) m
    left join public.creator_profiles c on c.user_id = m.id
    left join public.user_plans up on up.user_id = m.id
    left join public.wallets w on w.user_id = m.id;
  insert into public.withdrawn_generations(id, user_id, kind, status, provider, model, created_at)
    select g.id, g.owner, g.kind, g.status, g.provider, g.model, g.created_at
    from public.generations g where g.owner = p_owner;

  update public.character_assets set owner = null where character_id = any (v_kept);
  update public.characters set owner = null, former_user_id = p_owner, visibility = 'private',
    deleted_at = coalesce(deleted_at, pg_catalog.now()), updated_at = pg_catalog.now()
    where id = any (v_kept);

  delete from auth.users where id = p_owner;
  return 'deleted';
end;
$$;

-- 0026's function, which now also empties the characters kept above.
create or replace function public.purge_withdrawn_account(p_user uuid) returns text
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from auth.users where id = p_user) then return 'active_account'; end if;
  delete from public.credit_ledger where former_user_id = p_user and bucket = 'free';
  -- Tie a paid return to its order before the generation id that links them is removed.
  update public.credit_ledger r set generation_order_id = d.generation_order_id
    from public.credit_ledger d
    where r.former_user_id = p_user and r.reason = 'refund' and r.generation_order_id is null
      and d.former_user_id = p_user and d.reason = 'generation' and d.ref = r.ref;
  update public.credit_ledger set former_user_id = null,
    ref = case when reason in ('generation', 'refund') or strpos(ref, ':refund:') > 0 then 'purged:' || id::text else ref end
    where former_user_id = p_user;
  update public.payment_orders set former_user_id = null where former_user_id = p_user;
  -- Characters kept for other members' works: only an empty row stays, for those works to point at.
  insert into public.account_object_cleanup(bucket, object_path, is_folder, run_after)
    select 'refs', d.path, d.is_folder, pg_catalog.clock_timestamp() + interval '20 minutes'
    from (
      select f.path, false as is_folder from public.characters c
        cross join lateral (select c.ref_path as path union select c.thumb_path
          union select a.path from public.character_assets a where a.character_id = c.id) f
        where c.former_user_id = p_user
      union
      select pg_catalog.split_part(c.ref_path, '/', 1), true from public.characters c
        where c.former_user_id = p_user and pg_catalog.strpos(c.ref_path, '/') > 1
    ) d where d.path <> ''
    on conflict (bucket, object_path, is_folder) do nothing;
  update public.generation_policy_events e set character_snapshot = null
    where exists (select 1 from public.generation_characters gc join public.characters c on c.id = gc.character_id
      where gc.generation_id = e.generation_id and c.former_user_id = p_user);
  delete from public.character_assets a using public.characters c where c.id = a.character_id and c.former_user_id = p_user;
  update public.characters set name = '(삭제됨)', ref_path = 'purged', thumb_path = null, meta = '{}'::jsonb, former_user_id = null
    where former_user_id = p_user;
  delete from public.withdrawn_accounts where user_id = p_user;
  return 'purged';
end $$;

commit;
