-- Visual RAG uses exact cosine search over live, server-authorized image sources.
begin;

create extension if not exists vector with schema extensions;

create table public.visual_rag_curated_assets (
  id uuid primary key default gen_random_uuid(),
  r2_key text not null unique check (r2_key ~ '^curated/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](png|jpe?g|webp)$'),
  enabled boolean not null default true
);

create table public.visual_embeddings (
  id uuid primary key default gen_random_uuid(),
  source_kind text not null check (source_kind in ('result', 'ref', 'render', 'pose')),
  source_id uuid not null,
  source_path text not null check (source_path <> ''),
  owner_id uuid references auth.users(id) on delete cascade,
  corpus text not null check (corpus in ('shared', 'owner')),
  visibility text not null check (visibility in ('public', 'operator_curated', 'private')),
  analysis_version integer not null check (analysis_version > 0),
  analysis_json jsonb not null check (jsonb_typeof(analysis_json) = 'object'),
  embedding_model text not null check (embedding_model <> ''),
  embedding extensions.vector(1536) not null check (extensions.vector_norm(embedding) > 0),
  created_at timestamptz not null default now(),
  unique (source_kind, source_id, embedding_model),
  check (
    (corpus = 'owner' and owner_id is not null and visibility = 'private')
    or (corpus = 'shared' and (
      (source_kind = 'result' and visibility = 'public' and owner_id is not null)
      or (source_kind = 'ref' and visibility = 'operator_curated' and owner_id is null)
    ))
  )
);

create index visual_embeddings_corpus_model_version_owner_idx
  on public.visual_embeddings(corpus, embedding_model, analysis_version, owner_id);
create index visual_embeddings_owner_delete_idx on public.visual_embeddings(owner_id) where owner_id is not null;

alter table public.visual_rag_curated_assets enable row level security;
alter table public.visual_embeddings enable row level security;
revoke all on table public.visual_rag_curated_assets, public.visual_embeddings from public, anon, authenticated;
grant select, insert, update, delete on table public.visual_rag_curated_assets, public.visual_embeddings to service_role;

-- Shared results follow the same public visibility rule as /api/public-images.
-- An approved operator asset must have a separately registered key in the curated R2 prefix.
-- The source path changes when an original is replaced. Existing rows stay excluded until
-- reanalyzed for the new path. Keep curated keys immutable and register a new key on replacement.
create view public.visual_embedding_sources with (security_invoker = true) as
  with result_sources as (
    select g.id, g.owner, g.result_path,
      g.visibility <> 'private' or exists (
        select 1 from public.saved_poses s
        where s.result_generation_id = g.id and s.owner = g.owner
          and s.deleted_at is null and s.visibility = 'with_image'
      ) as is_public
    from public.generations g
    where g.status = 'done' and g.result_path <> ''
  )
  select 'result'::text as source_kind, r.id as source_id, 'results'::text as source_bucket,
    r.result_path as source_path, r.owner as owner_id,
    case when r.is_public then 'shared' else 'owner' end as corpus,
    case when r.is_public then 'public' else 'private' end as visibility
  from result_sources r
  union all
  select 'ref', c.id, 'r2', c.r2_key, null::uuid, 'shared', 'operator_curated'
  from public.visual_rag_curated_assets c where c.enabled
  union all
  select 'render', g.id, 'renders', g.render_path, g.owner, 'owner', 'private'
  from public.generations g where g.status = 'done' and g.render_path <> ''
  union all
  select 'ref', a.id, 'refs', a.path, a.owner, 'owner', 'private'
  from public.character_assets a
  join public.characters c on c.id = a.character_id and c.owner = a.owner
  where c.deleted_at is null and a.path <> ''
  union all
  select 'ref', c.id, 'refs', c.ref_path, c.owner, 'owner', 'private'
  from public.characters c
  where c.deleted_at is null and c.ref_path <> ''
    and not exists (
      select 1 from public.character_assets a
      where a.character_id = c.id and a.owner = c.owner and a.path = c.ref_path
    )
  union all
  select 'pose', s.id, 'pose-thumbs', s.thumb_path, s.owner, 'owner', 'private'
  from public.saved_poses s
  where s.deleted_at is null and s.visibility = 'private' and s.thumb_path <> '';

revoke all on table public.visual_embedding_sources from public, anon, authenticated;
grant select on table public.visual_embedding_sources to service_role;

create function public.match_visual_embeddings_owner(
  p_query extensions.vector, p_owner uuid, p_model text, p_version integer,
  p_min_similarity double precision, p_match_count integer
)
returns table (source_kind text, source_id uuid, source_path text, analysis_json jsonb, similarity double precision)
language sql stable security definer set search_path = '' as $$
  with query as materialized (
    select p_query as embedding
    where extensions.vector_dims(p_query) = 1536 and extensions.vector_norm(p_query) > 0
      and p_min_similarity between -1 and 1
  )
  select e.source_kind, e.source_id, e.source_path, e.analysis_json,
    1 - d.distance as similarity
  from public.visual_embeddings e
  join public.visual_embedding_sources s using (source_kind, source_id, source_path, corpus, visibility)
  cross join query q
  cross join lateral (select e.embedding operator(extensions.<=>) q.embedding as distance) d
  where e.corpus = 'owner' and e.owner_id = p_owner and s.owner_id = p_owner
    and e.embedding_model = p_model and e.analysis_version = p_version
    and 1 - d.distance >= p_min_similarity
  order by d.distance, e.source_kind, e.source_id
  limit least(greatest(coalesce(p_match_count, 2), 1), 20);
$$;

create function public.match_visual_embeddings_shared(
  p_query extensions.vector, p_model text, p_version integer,
  p_min_similarity double precision, p_match_count integer
)
returns table (source_kind text, source_id uuid, source_path text, analysis_json jsonb, similarity double precision)
language sql stable security definer set search_path = '' as $$
  with query as materialized (
    select p_query as embedding
    where extensions.vector_dims(p_query) = 1536 and extensions.vector_norm(p_query) > 0
      and p_min_similarity between -1 and 1
  )
  select e.source_kind, e.source_id, e.source_path, e.analysis_json,
    1 - d.distance as similarity
  from public.visual_embeddings e
  join public.visual_embedding_sources s using (source_kind, source_id, source_path, corpus, visibility)
  cross join query q
  cross join lateral (select e.embedding operator(extensions.<=>) q.embedding as distance) d
  where e.corpus = 'shared' and e.owner_id is not distinct from s.owner_id
    and e.embedding_model = p_model and e.analysis_version = p_version
    and 1 - d.distance >= p_min_similarity
  order by d.distance, e.source_kind, e.source_id
  limit least(greatest(coalesce(p_match_count, 2), 1), 20);
$$;

revoke all on function public.match_visual_embeddings_owner(extensions.vector, uuid, text, integer, double precision, integer) from public, anon, authenticated;
revoke all on function public.match_visual_embeddings_shared(extensions.vector, text, integer, double precision, integer) from public, anon, authenticated;
grant execute on function public.match_visual_embeddings_owner(extensions.vector, uuid, text, integer, double precision, integer) to service_role;
grant execute on function public.match_visual_embeddings_shared(extensions.vector, text, integer, double precision, integer) to service_role;

commit;
