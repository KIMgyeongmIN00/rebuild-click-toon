-- Execute only against a disposable database after 0001 + 0002. All fixtures roll back.
begin;
insert into auth.users (id) values ('f1000000-0000-4000-8000-000000000001'), ('f1000000-0000-4000-8000-000000000002');
insert into public.characters (id,owner,name,ref_path) values
  ('f2000000-0000-4000-8000-000000000001','f1000000-0000-4000-8000-000000000001','A','a'),
  ('f2000000-0000-4000-8000-000000000002','f1000000-0000-4000-8000-000000000002','B','b');
do $$
declare a uuid := 'f1000000-0000-4000-8000-000000000001'; b uuid := 'f1000000-0000-4000-8000-000000000002';
  c uuid := 'f2000000-0000-4000-8000-000000000001'; d uuid := 'f2000000-0000-4000-8000-000000000002';
  g uuid; h uuid; r uuid; r2 uuid; rejected boolean;
begin
  if has_function_privilege('authenticated','public.enqueue_quality_retry(uuid,uuid,text)','execute') then raise exception 'retry privilege violation'; end if;
  g := public.enqueue_metered_generation(c,'google','{}',null,'same','g',a,'pose',array[c],null,true);
  if public.enqueue_metered_generation(c,'google','{}',null,'same','g',a,'pose',array[c],null,true) <> g then raise exception 'initial idempotency'; end if;
  rejected := false;
  begin perform public.enqueue_metered_generation(c,'openai','{}',null,'same','g',a,'pose',array[c],null,true); exception when others then if sqlerrm='IDEMPOTENCY_KEY_CONFLICT' then rejected:=true; else raise; end if; end;
  if not rejected then raise exception 'different initial payload accepted'; end if;
  rejected := false;
  begin perform public.enqueue_quality_retry(a,g,'r'); exception when others then if sqlerrm='RETRY_SOURCE_NOT_DONE' then rejected:=true; else raise; end if; end;
  if not rejected then raise exception 'retry accepted unfinished job'; end if;
  update public.generations set status='done' where id=g;
  update public.characters set name='changed' where id=c;
  rejected := false;
  begin perform public.enqueue_quality_retry(a,g,'r'); exception when others then if sqlerrm='RETRY_INPUT_CHANGED' then rejected:=true; else raise; end if; end;
  if not rejected then raise exception 'modified source accepted'; end if;
  update public.characters set name='A' where id=c;
  r := public.enqueue_quality_retry(a,g,'r');
  if public.enqueue_quality_retry(a,g,'r') <> r then raise exception 'retry idempotency'; end if;
  rejected := false;
  begin perform public.enqueue_metered_generation(c,'google','{}',null,'same','r',a,'pose',array[c],null,true); exception when others then if sqlerrm='IDEMPOTENCY_KEY_CONFLICT' then rejected:=true; else raise; end if; end;
  if not rejected then raise exception 'retry key accepted for initial'; end if;
  rejected := false;
  begin perform public.enqueue_quality_retry(a,g,'r2'); exception when others then if sqlerrm='GENERATION_IN_PROGRESS' then rejected:=true; else raise; end if; end;
  if not rejected then raise exception 'active slot bypass'; end if;
  update public.generations set status='done' where id=r;
  r2 := public.enqueue_quality_retry(a,r,'r2');
  update public.generations set status='done' where id=r2;
  delete from public.generations where id=r;
  rejected := false;
  begin perform public.enqueue_quality_retry(a,g,'r3'); exception when others then if sqlerrm='RETRY_LIMIT_REACHED' then rejected:=true; else raise; end if; end;
  if not rejected then raise exception 'retry deletion bypass'; end if;
  h := public.enqueue_metered_generation(c,'google','{}',null,null,'h',a,'concept',array[c],null,true);
  update public.generations set status='failed' where id=h;
  h := public.enqueue_metered_generation(c,'google','{}',null,null,'h2',a,'pose',array[c],null,true);
  update public.generations set status='done' where id=h;
  delete from public.generations where id=h;
  rejected := false;
  begin perform public.enqueue_metered_generation(c,'google','{}',null,null,'h3',a,'pose',array[c],null,true); exception when others then if sqlerrm='HOURLY_GENERATION_LIMIT' then rejected:=true; else raise; end if; end;
  if not rejected then raise exception 'hourly deletion bypass'; end if;
  perform public.enqueue_metered_generation(d,'google','{}',null,null,'g',b,'pose',array[d],null,true);
  update public.generation_policy_events set created_at=now()-interval '61 minutes' where owner=a and event_kind='initial';
  perform public.enqueue_metered_generation(c,'google','{}',null,null,'h3',a,'pose',array[c],null,true);
  rejected := false;
  begin perform public.enqueue_quality_retry(b,g,'foreign'); exception when others then if sqlerrm='RETRY_NOT_FOUND' then rejected:=true; else raise; end if; end;
  if not rejected then raise exception 'cross owner retry'; end if;
end $$;
rollback;
