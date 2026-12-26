-- Removes visual_index_jobs.source_revision, which was written when a job finished and never read.
-- Requires 0019. Independent of 0029. NOT additive: the dropped values cannot be brought back without a backup.
-- p_revision is still required: it is compared with the current image before the vector is stored.
begin;
set local lock_timeout = '5s';

create or replace function public.store_visual_index_result(
  p_job uuid, p_lease uuid, p_source_path text, p_owner uuid, p_revision text,
  p_analysis_version integer, p_analysis jsonb, p_model text, p_embedding extensions.vector
)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_job public.visual_index_jobs%rowtype;
  v_corpus text;
  v_visibility text;
begin
  select * into v_job from public.visual_index_jobs j
  where j.id = p_job and j.status = 'processing' and j.lease_token = p_lease
  for update;
  if not found then return 'lease_lost'; end if;
  if v_job.analysis_version is distinct from p_analysis_version or v_job.embedding_model is distinct from p_model
    or p_analysis is null or pg_catalog.jsonb_typeof(p_analysis) <> 'object'
    or p_embedding is null or extensions.vector_dims(p_embedding) <> 1536 or extensions.vector_norm(p_embedding) <= 0 then
    raise exception 'invalid visual index result' using errcode = '22023';
  end if;

  perform 1 from public.generations g
  where g.id = v_job.generation_id and g.owner = p_owner and g.status = 'done' and g.result_path = p_source_path
  for share;
  if found then
    select s.corpus, s.visibility into v_corpus, v_visibility
    from public.visual_embedding_sources s
    where s.source_kind = 'result' and s.source_id = v_job.generation_id
      and s.source_path = p_source_path and s.owner_id = p_owner;
  end if;
  if v_corpus is null or not exists (
    select 1 from public.image_object_map m
    where m.source_bucket = 'results' and m.source_path = p_source_path
      and m.copy_state = 'verified' and m.r2_key = p_revision
  ) then
    update public.visual_index_jobs j
    set status = 'skipped', last_error = 'source_changed', lease_token = null, lease_expires_at = null,
      published_at = null, completed_at = pg_catalog.now(), updated_at = pg_catalog.now()
    where j.id = p_job;
    return 'stale';
  end if;

  insert into public.visual_embeddings
    (source_kind, source_id, source_path, owner_id, corpus, visibility, analysis_version, analysis_json, embedding_model, embedding)
  values ('result', v_job.generation_id, p_source_path, p_owner, v_corpus, v_visibility, p_analysis_version, p_analysis, p_model, p_embedding)
  on conflict (source_kind, source_id, embedding_model) do update
  set source_path = excluded.source_path, owner_id = excluded.owner_id, corpus = excluded.corpus,
    visibility = excluded.visibility, analysis_version = excluded.analysis_version,
    analysis_json = excluded.analysis_json, embedding = excluded.embedding
  -- Never replace a vector written by a newer analysis contract.
  where public.visual_embeddings.analysis_version <= excluded.analysis_version;

  update public.visual_index_jobs j
  set status = 'done', last_error = null, lease_token = null, lease_expires_at = null,
    published_at = null, completed_at = pg_catalog.now(), updated_at = pg_catalog.now()
  where j.id = p_job;
  return 'stored';
end;
$$;

alter table public.visual_index_jobs drop column source_revision;

commit;
