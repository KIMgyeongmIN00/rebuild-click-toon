-- Run after 0038. All fixtures roll back. Prints VERIFY_OK. Does not depend on existing data.
begin;

do $$
declare
  maker uuid := gen_random_uuid(); fan uuid := gen_random_uuid(); stranger uuid := gen_random_uuid();
  hero uuid; solo uuid; draft uuid; work uuid; own_work uuid; fn text;
begin
  foreach fn in array array['can_use_character(uuid,uuid)', 'shared_characters_for(uuid,uuid[])', 'set_character_visibility(uuid,uuid,text)',
    'save_shared_character(uuid,uuid)', 'unsave_character(uuid,uuid)', 'delete_account_v2(uuid,boolean)', 'purge_withdrawn_account(uuid)',
    'image_owner_can_read(text,text,uuid)', 'enqueue_metered_generation(uuid,text,jsonb,text,text,text,uuid,text,uuid[],jsonb,boolean)'] loop
    if has_function_privilege('anon', 'public.' || fn, 'execute') or has_function_privilege('authenticated', 'public.' || fn, 'execute')
      or not has_function_privilege('service_role', 'public.' || fn, 'execute') then raise exception 'privileges of %', fn; end if;
  end loop;
  if has_table_privilege('authenticated', 'public.character_saves', 'select, insert, update, delete')
    or has_table_privilege('service_role', 'public.character_saves', 'insert')
    or not (select relrowsecurity from pg_class where oid = 'public.character_saves'::regclass) then raise exception 'table privileges'; end if;

  insert into auth.users(id) values (maker), (fan), (stranger);
  insert into public.characters(owner, name, ref_path, thumb_path) values (maker, 'hero', 'verify38-hero/front.png', 'verify38-hero/thumb.png') returning id into hero;
  insert into public.character_assets(character_id, owner, kind, path) values (hero, maker, 'back', 'verify38-hero/back.png');
  insert into public.characters(owner, name, ref_path) values (maker, 'solo', 'verify38-solo/front.png') returning id into solo;
  insert into public.characters(owner, name, ref_path) values (maker, 'draft', 'verify38-draft/pending') returning id into draft;

  -- Private by default: nobody else can save, use or see it.
  if (select visibility from public.characters where id = hero) <> 'private' then raise exception 'not private by default'; end if;
  if public.save_shared_character(hero, fan) or public.can_use_character(hero, fan) or not public.can_use_character(hero, maker) then raise exception 'private character open'; end if;
  begin perform public.enqueue_metered_generation(hero, 'openai', '{}', null, null, 'v38-0', fan, 'pose', array[hero], null, true); raise exception 'private character drawn';
  exception when raise_exception then if sqlerrm <> 'INVALID_CHARACTER_OWNER' then raise; end if; end;

  -- Only the maker shares, and only with a picture. Sharing alone is not using: it has to be saved.
  if public.set_character_visibility(hero, fan, 'shared') then raise exception 'shared by another member'; end if;
  begin perform public.set_character_visibility(draft, maker, 'shared'); raise exception 'draft shared';
  exception when raise_exception then if sqlerrm <> 'CHARACTER_NOT_READY' then raise; end if; end;
  begin perform public.set_character_visibility(hero, maker, 'open'); raise exception 'unknown visibility';
  exception when raise_exception then if sqlerrm <> 'INVALID_VISIBILITY' then raise; end if; end;
  -- A write and the check of it are separate statements: a stable function does not see the write of its own statement.
  if not public.set_character_visibility(hero, maker, 'shared') then raise exception 'not shared'; end if;
  if (select share_confirmed_at from public.characters where id = hero) is null or (select share_confirmed_at from public.characters where id = solo) is not null then raise exception 'confirmation time'; end if;
  if public.can_use_character(hero, fan) then raise exception 'sharing'; end if;
  if public.save_shared_character(hero, maker) then raise exception 'own character saved'; end if;
  if not public.save_shared_character(hero, fan) or not public.save_shared_character(hero, fan) then raise exception 'not saved'; end if;
  if not public.can_use_character(hero, fan) or public.can_use_character(hero, stranger) then raise exception 'saving'; end if;
  if (select array_agg(id) from public.shared_characters_for(fan, array[hero, solo])) is distinct from array[hero]
    or exists (select 1 from public.shared_characters_for(maker, array[hero])) then raise exception 'shared list'; end if;
  if not public.image_owner_can_read('refs', 'verify38-hero/front.png', fan) or not public.image_owner_can_read('refs', 'verify38-hero/back.png', fan)
    or public.image_owner_can_read('refs', 'verify38-solo/front.png', fan) or public.image_owner_can_read('refs', 'verify38-hero/front.png', stranger)
    or not public.image_owner_can_read('refs', 'verify38-hero/back.png', maker) then raise exception 'picture access'; end if;

  -- The work belongs to the member who made it. Pictures of the character itself stay with its maker.
  begin perform public.enqueue_metered_generation(hero, 'openai', '{}', null, null, 'v38-c', fan, 'concept', array[hero], null, true); raise exception 'concept drawn by another member';
  exception when raise_exception then if sqlerrm <> 'INVALID_CHARACTER_OWNER' then raise; end if; end;
  work := public.enqueue_metered_generation(hero, 'openai', '{}', fan || '/r.png', null, 'v38-1', fan, 'pose', array[hero], null, true);
  update public.generations set status = 'done', result_path = fan || '/verify38.png' where id = work;
  if (select character_snapshot->0->>'ref_path' from public.generation_policy_events where generation_id = work) is distinct from 'verify38-hero/front.png' then raise exception 'snapshot'; end if;
  own_work := public.enqueue_metered_generation(hero, 'openai', '{}', null, null, 'v38-2', maker, 'pose', array[hero, solo], null, true);
  update public.generations set status = 'done', result_path = hero || '/verify38-own.png' where id = own_work;
  own_work := public.enqueue_quality_retry(fan, work, 'v38-r1');
  update public.generations set status = 'failed' where id = own_work;

  -- Sharing stopped: no new picture, no remake, no view. The finished work stays. Sharing again reopens it.
  if not public.set_character_visibility(hero, maker, 'private') then raise exception 'not unshared'; end if;
  if public.can_use_character(hero, fan)
    or public.image_owner_can_read('refs', 'verify38-hero/front.png', fan) then raise exception 'unshared character usable'; end if;
  begin perform public.enqueue_metered_generation(hero, 'openai', '{}', null, null, 'v38-3', fan, 'pose', array[hero], null, true); raise exception 'unshared character drawn';
  exception when raise_exception then if sqlerrm <> 'INVALID_CHARACTER_OWNER' then raise; end if; end;
  begin perform public.enqueue_quality_retry(fan, work, 'v38-r2'); raise exception 'unshared character remade';
  exception when raise_exception then if sqlerrm <> 'RETRY_INPUT_CHANGED' then raise; end if; end;
  if not public.image_owner_can_read('results', fan || '/verify38.png', fan) then raise exception 'finished work closed'; end if;
  perform public.set_character_visibility(hero, maker, 'shared');
  if not public.can_use_character(hero, fan) then raise exception 'shared again'; end if;

  -- Deleting: same as above, and the row and its pictures stay.
  if public.soft_delete_character(hero, fan) or not public.soft_delete_character(hero, maker) then raise exception 'delete'; end if;
  if public.can_use_character(hero, fan)
    or public.save_shared_character(hero, stranger) or public.set_character_visibility(hero, maker, 'shared') then raise exception 'deleted character usable'; end if;
  if exists (select 1 from public.account_object_cleanup where object_path like 'verify38-%') then raise exception 'pictures queued by a delete'; end if;

  -- Leaving: the used character stays without an owner, the unused ones go with their files.
  if public.delete_account_v2(maker, true) <> 'deleted' then raise exception 'withdrawal'; end if;
  set constraints all immediate;
  if not exists (select 1 from public.characters where id = hero and owner is null and former_user_id = maker and visibility = 'private' and deleted_at is not null and ref_path = 'verify38-hero/front.png')
    or not exists (select 1 from public.character_assets where character_id = hero and owner is null)
    or exists (select 1 from public.characters where id in (solo, draft)) then raise exception 'characters after withdrawal'; end if;
  if not exists (select 1 from public.generations where id = work and owner = fan and status = 'done' and character_id = hero)
    or exists (select 1 from public.generations where owner = maker) then raise exception 'works after withdrawal'; end if;
  if exists (select 1 from public.account_object_cleanup where object_path like 'verify38-hero%' or object_path in (hero::text, fan::text, fan || '/verify38.png'))
    or not exists (select 1 from public.account_object_cleanup where bucket = 'refs' and object_path = 'verify38-solo' and is_folder)
    or not exists (select 1 from public.account_object_cleanup where bucket = 'results' and object_path = solo::text and is_folder)
    or not exists (select 1 from public.account_object_cleanup where bucket = 'results' and object_path = maker::text and is_folder)
    or not exists (select 1 from public.account_object_cleanup where bucket = 'results' and object_path = hero || '/verify38-own.png') then raise exception 'files after withdrawal'; end if;
  if public.can_use_character(hero, fan) or public.can_use_character(hero, null) then raise exception 'ownerless character usable'; end if;

  -- Full erasure empties what was kept; the other member's work stays.
  if public.purge_withdrawn_account(maker) <> 'purged' then raise exception 'purge'; end if;
  if not exists (select 1 from public.characters where id = hero and name = '(삭제됨)' and ref_path = 'purged' and thumb_path is null and meta = '{}' and former_user_id is null)
    or exists (select 1 from public.character_assets where character_id = hero)
    or exists (select 1 from public.generation_policy_events where generation_id = work and character_snapshot is not null)
    or not exists (select 1 from public.generations where id = work and status = 'done') then raise exception 'rows after purge'; end if;
  if (select count(*) from public.account_object_cleanup where bucket = 'refs' and object_path like 'verify38-hero%') <> 4 then raise exception 'files after purge'; end if;

  -- A member who only used a character leaves nothing behind.
  insert into public.characters(owner, name, ref_path, visibility) values (stranger, 'other', 'verify38-other/front.png', 'shared') returning id into solo;
  perform public.save_shared_character(solo, fan);
  if not public.unsave_character(solo, fan) or public.unsave_character(solo, fan) then raise exception 'unsave'; end if;
  if public.can_use_character(solo, fan) then raise exception 'unsaving'; end if;
  perform public.save_shared_character(solo, fan);
  perform public.delete_account_v2(fan, true);
  if exists (select 1 from public.character_saves where user_id = fan) or not public.can_use_character(solo, stranger) then raise exception 'member who saved left'; end if;
  raise notice 'VERIFY_OK';
end $$;
select 'VERIFY_OK' as result;

rollback;
