-- Run only inside the bootstrap transaction, followed by ROLLBACK.
-- These fixed IDs are temporary fixtures and are never committed.
insert into auth.users (id) values
  ('00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8000-000000000002');

insert into public.characters (id, owner, name, ref_path) values
  ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001', 'A', 'a'),
  ('10000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000001', 'A2', 'a2'),
  ('10000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000002', 'B', 'b');

do $$
declare a uuid := '00000000-0000-4000-8000-000000000001';
        b uuid := '00000000-0000-4000-8000-000000000002';
        ca uuid := '10000000-0000-4000-8000-000000000001';
        cb uuid := '10000000-0000-4000-8000-000000000002';
        ca2 uuid := '10000000-0000-4000-8000-000000000003';
        g uuid; g2 uuid; rejected boolean;
begin
  if (select count(*) from public.wallets where user_id in (a,b)) <> 2 then raise exception 'wallet trigger failed'; end if;
  if has_function_privilege('authenticated', 'public.soft_delete_character(uuid,uuid)', 'execute')
     or has_function_privilege('anon', 'public.enqueue_metered_generation(uuid,text,jsonb,text,text,text,uuid,text,uuid[],jsonb,boolean)', 'execute')
  then raise exception 'RPC role privilege failure'; end if;
  g := public.enqueue_metered_generation(ca,'google','{}'::jsonb,null,null,'same',a,'pose',array[ca,ca2],null,true);
  g2 := public.enqueue_metered_generation(ca,'google','{}'::jsonb,null,null,'same',a,'pose',array[ca],null,true);
  if g <> g2 or (select count(*) from public.job_outbox where generation_id = g) <> 1 then raise exception 'idempotency/outbox failure'; end if;
  if (select count(*) from public.generation_characters where generation_id = g) <> 2 then raise exception 'multi-character association failure'; end if;
  perform public.enqueue_metered_generation(cb,'google','{}'::jsonb,null,null,'same',b,'pose',array[cb],null,true);
  rejected := false;
  begin perform public.enqueue_metered_generation(ca,'google','{}'::jsonb,null,null,'other',a,'pose',array[ca],null,true);
  exception when others then if sqlerrm = 'GENERATION_IN_PROGRESS' then rejected := true; else raise; end if; end;
  if not rejected then raise exception 'active slot was not enforced'; end if;
  rejected := false;
  begin perform public.enqueue_metered_generation(cb,'google','{}'::jsonb,null,null,'cross',a,'pose',array[cb],null,true);
  exception when others then if sqlerrm = 'GENERATION_IN_PROGRESS' then rejected := true; else raise; end if; end;
  update public.generations set status = 'done' where id = g;
  rejected := false;
  begin perform public.enqueue_metered_generation(cb,'google','{}'::jsonb,null,null,'cross',a,'pose',array[cb],null,true);
  exception when others then if sqlerrm = 'INVALID_CHARACTER_OWNER' then rejected := true; else raise; end if; end;
  if not rejected then raise exception 'cross-owner character accepted'; end if;
  if not public.soft_delete_character(ca,a) then raise exception 'soft deletion failed'; end if;
  if not exists (select 1 from public.generations where id = g) or not exists (select 1 from public.generation_characters where generation_id = g and character_id = ca) then raise exception 'history was not preserved'; end if;
  rejected := false;
  begin perform public.enqueue_metered_generation(ca,'google','{}'::jsonb,null,null,'deleted',a,'pose',array[ca],null,true);
  exception when others then if sqlerrm = 'INVALID_CHARACTER_OWNER' then rejected := true; else raise; end if; end;
  if not rejected then raise exception 'deleted character accepted'; end if;
end $$;

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
do $$ begin
  if (select count(*) from public.characters) <> 1 then raise exception 'deleted or other-user character visible'; end if;
  if (select count(*) from public.generations) <> 1 then raise exception 'own history not visible'; end if;
  if (select count(*) from public.wallets) <> 1 then raise exception 'wallet RLS failure'; end if;
end $$;
reset role;
delete from auth.users where id in ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002');
set constraints all immediate;
do $$ begin
  if exists (select 1 from public.generations) or exists (select 1 from public.characters) then raise exception 'account foreign-key cleanup failed'; end if;
end $$;
