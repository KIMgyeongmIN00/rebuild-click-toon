-- Run after 0013. All fixtures roll back. Prints VERIFY_OK.
begin;

do $$
declare
  member uuid := gen_random_uuid();
  other_member uuid := gen_random_uuid();
  member_character uuid := gen_random_uuid();
  other_character uuid := gen_random_uuid();
  direct_result uuid := gen_random_uuid();
  pose_result uuid := gen_random_uuid();
  weak_result uuid := gen_random_uuid();
  old_version_result uuid := gen_random_uuid();
  owner_result uuid := gen_random_uuid();
  other_result uuid := gen_random_uuid();
  forged_result uuid := gen_random_uuid();
  public_pose uuid := gen_random_uuid();
  curated uuid := gen_random_uuid();
  unapproved uuid := gen_random_uuid();
  model text := 'verify-visual-' || gen_random_uuid();
  curated_key text := 'curated/' || curated || '.png';
  query_vector extensions.vector := (array[1::real] || array_fill(0::real, array[1535]))::extensions.vector;
  orthogonal extensions.vector := (array[0::real, 1::real] || array_fill(0::real, array[1534]))::extensions.vector;
  zero_vector extensions.vector := array_fill(0::real, array[1536])::extensions.vector;
  candidates uuid[];
  owner_rpc text := 'public.match_visual_embeddings_owner(extensions.vector,uuid,text,integer,double precision,integer)';
  shared_rpc text := 'public.match_visual_embeddings_shared(extensions.vector,text,integer,double precision,integer)';
begin
  if not exists (
    select 1 from pg_extension e join pg_namespace n on n.oid = e.extnamespace
    where e.extname = 'vector' and n.nspname = 'extensions'
  ) then raise exception 'vector extension not in extensions schema'; end if;

  if has_function_privilege('anon', owner_rpc, 'execute')
    or has_function_privilege('authenticated', owner_rpc, 'execute')
    or has_function_privilege('anon', shared_rpc, 'execute')
    or has_function_privilege('authenticated', shared_rpc, 'execute')
    or not has_function_privilege('service_role', owner_rpc, 'execute')
    or not has_function_privilege('service_role', shared_rpc, 'execute')
    or has_table_privilege('anon', 'public.visual_embeddings', 'select')
    or has_table_privilege('authenticated', 'public.visual_embeddings', 'insert')
    or has_table_privilege('authenticated', 'public.visual_rag_curated_assets', 'insert')
    or has_table_privilege('anon', 'public.visual_embedding_sources', 'select')
    or has_table_privilege('authenticated', 'public.visual_embedding_sources', 'select')
    or not has_table_privilege('service_role', 'public.visual_embedding_sources', 'select')
    or not (select relrowsecurity from pg_class where oid = 'public.visual_embeddings'::regclass)
    or not (select relrowsecurity from pg_class where oid = 'public.visual_rag_curated_assets'::regclass)
  then raise exception 'visual RAG grants or RLS incorrect'; end if;

  insert into auth.users(id) values (member), (other_member);
  insert into public.characters(id, owner, name, ref_path) values
    (member_character, member, 'vector fixture', 'verify/member-ref.png'),
    (other_character, other_member, 'vector fixture', 'verify/other-ref.png');

  insert into public.generations(id, owner, character_id, provider, status, pose, result_path, visibility) values
    (direct_result, member, member_character, 'openai', 'done', '{}', 'verify/direct.png', 'composition'),
    (pose_result, member, member_character, 'openai', 'done', '{}', 'verify/linked.png', 'private'),
    (weak_result, member, member_character, 'openai', 'done', '{}', 'verify/weak.png', 'composition'),
    (old_version_result, member, member_character, 'openai', 'done', '{}', 'verify/old.png', 'composition'),
    (owner_result, member, member_character, 'openai', 'done', '{}', 'verify/private.png', 'private'),
    (other_result, other_member, other_character, 'openai', 'done', '{}', 'verify/other.png', 'private'),
    (forged_result, member, member_character, 'openai', 'done', '{}', 'verify/forged.png', 'private');
  insert into public.saved_poses(id, owner, name, scope, data, visibility, result_generation_id)
    values (public_pose, member, 'linked image', 'scene', '{}', 'with_image', pose_result);
  insert into public.visual_rag_curated_assets(id, r2_key) values (curated, curated_key);

  insert into public.visual_embeddings
    (source_kind, source_id, source_path, owner_id, corpus, visibility, analysis_version, analysis_json, embedding_model, embedding)
  values
    ('result', direct_result, 'verify/direct.png', member, 'shared', 'public', 1, '{}', model, query_vector),
    ('result', pose_result, 'verify/linked.png', member, 'shared', 'public', 1, '{}', model, query_vector),
    ('result', weak_result, 'verify/weak.png', member, 'shared', 'public', 1, '{}', model, orthogonal),
    ('result', old_version_result, 'verify/old.png', member, 'shared', 'public', 2, '{}', model, query_vector),
    ('result', owner_result, 'verify/private.png', member, 'owner', 'private', 1, '{}', model, query_vector),
    ('result', other_result, 'verify/other.png', other_member, 'owner', 'private', 1, '{}', model, query_vector),
    ('result', forged_result, 'verify/forged.png', member, 'shared', 'public', 1, '{}', model, query_vector),
    ('ref', curated, curated_key, null, 'shared', 'operator_curated', 1, '{}', model, query_vector),
    ('ref', unapproved, 'curated/' || unapproved || '.png', null, 'shared', 'operator_curated', 1, '{}', model, query_vector);

  candidates := array(select source_id from public.match_visual_embeddings_shared(query_vector, model, 1, 0.8, 20));
  if cardinality(candidates) <> 3 or not candidates @> array[direct_result, pose_result, curated]
  then raise exception 'shared search: visibility, minimum score or version filter incorrect'; end if;
  if (select count(*) from public.match_visual_embeddings_shared(query_vector, model, 1, 1, 2)) <> 2
    or (select count(*) from public.match_visual_embeddings_shared(query_vector, model, 1, 0, 20)) <> 4
    or exists (select 1 from public.match_visual_embeddings_shared(query_vector, model || '-missing', 1, 0, 20))
    or exists (select 1 from public.match_visual_embeddings_shared(zero_vector, model, 1, 0, 20))
    or exists (select 1 from public.match_visual_embeddings_shared('[1,0]'::extensions.vector, model, 1, 0, 20))
  then raise exception 'shared search: exact boundary, top-k, model or query vector guard incorrect'; end if;

  if array(select source_id from public.match_visual_embeddings_owner(query_vector, member, model, 1, 0.8, 20)) <> array[owner_result]
    or array(select source_id from public.match_visual_embeddings_owner(query_vector, other_member, model, 1, 0.8, 20)) <> array[other_result]
    or exists (select 1 from public.match_visual_embeddings_owner(query_vector, null, model, 1, 0.8, 20))
  then raise exception 'owner search crossed a corpus or owner boundary'; end if;

  begin
    update public.visual_embeddings set embedding = '[1,0]'::extensions.vector where source_id = direct_result;
    raise exception '1536 dimensions not enforced';
  exception when data_exception then null;
  end;
  begin
    insert into public.visual_embeddings
      (source_kind, source_id, source_path, owner_id, corpus, visibility, analysis_version, analysis_json, embedding_model, embedding)
    values ('result', owner_result, 'verify/private.png', null, 'shared', 'operator_curated', 1, '{}', model || '-forged', query_vector);
    raise exception 'private result entered operator corpus';
  exception when check_violation then null;
  end;
  begin
    insert into public.visual_embeddings
      (source_kind, source_id, source_path, owner_id, corpus, visibility, analysis_version, analysis_json, embedding_model, embedding)
    select source_kind, source_id, source_path, owner_id, corpus, visibility, analysis_version, analysis_json, embedding_model, embedding
    from public.visual_embeddings where source_id = owner_result;
    raise exception 'duplicate source and model accepted';
  exception when unique_violation then null;
  end;

  update public.saved_poses set deleted_at = now() where id = public_pose;
  update public.generations set result_path = 'verify/replacement.png' where id = direct_result;
  update public.visual_rag_curated_assets set enabled = false where id = curated;
  if exists (select 1 from public.match_visual_embeddings_shared(query_vector, model, 1, 0.8, 20))
  then raise exception 'removed public link, replaced file or disabled operator asset was searchable'; end if;

  delete from public.generations where id = owner_result;
  if exists (select 1 from public.match_visual_embeddings_owner(query_vector, member, model, 1, 0.8, 20))
  then raise exception 'deleted result was searchable'; end if;
  delete from auth.users where id = other_member;
  if exists (select 1 from public.visual_embeddings where owner_id = other_member)
  then raise exception 'account removal did not cascade to embeddings'; end if;

  raise notice 'VERIFY_OK';
end $$;

rollback;
