-- A picture made for a character (generations.kind = 'concept') belongs to the character, not to
-- the works: it can never be public. Requires 0028. The app works before and after this.
begin;

-- Ones published before this rule. The pictures and the characters stay.
update public.generations set visibility = 'private' where kind = 'concept' and visibility <> 'private';

-- One rule for the feed, the chart, the author page and the public image address, which all read visibility.
alter table public.generations add constraint generations_character_picture_private
  check (kind <> 'concept' or visibility = 'private');

-- 0028's check, now also refusing a character's picture as the result shown with a saved pose.
create or replace function public.saved_pose_result_is_own() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.result_generation_id is null then return new; end if;
  perform 1 from public.generations g where g.id = new.result_generation_id and g.owner = new.owner and g.status = 'done' and g.kind = 'pose' for key share;
  if not found then raise exception 'RESULT_NOT_OWNED'; end if;
  return new;
end $$;
revoke all on function public.saved_pose_result_is_own() from public, anon, authenticated;

commit;
