/**
 * HISTORICAL one-time migration tool. Copies the five legacy Supabase Storage buckets to private R2.
 * The app no longer uses Supabase Storage at all; this is the only script that still reads it, and it
 * cannot run after the Supabase originals are deleted. Source deletion is a separate cutover.
 */
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { IMAGE_R2_BUCKET, createR2Client, encodeObjectPath } from "./r2-rest.mjs";

const BUCKETS = ["avatars", "pose-thumbs", "refs", "renders", "results"];
const SQL_BUCKETS = "'avatars', 'pose-thumbs', 'refs', 'renders', 'results'";
const PAGE_SIZE = 250;
const COPY_BATCH = 16;
const COPY_WORKERS = 4;
const MAX_REST_UPLOAD = 300_000_000;
const TYPES = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const etag = (value) => value?.trim().replace(/^W\//, "").replace(/^"|"$/g, "");
const contentType = (value) => value?.split(";", 1)[0].trim().toLowerCase() ?? "";
const hasMetadata = (row) => Number.isSafeInteger(row.size) && row.size >= 0;

/** Only the connection pieces reach psql, no password on argv and no raw diagnostics. */
function psqlRunner(env) {
  let db;
  try {
    db = new URL(env.REBUILD_SUPABASE_SESSION_POOLER_URL);
    if (!["postgresql:", "postgres:"].includes(db.protocol) || !db.hostname || !db.username) throw new Error();
  } catch {
    throw new Error("Set REBUILD_SUPABASE_SESSION_POOLER_URL to a valid PostgreSQL URL");
  }
  const pgEnv = {
    PATH: env.PATH,
    PGHOST: db.hostname,
    PGPORT: db.port || "5432",
    PGDATABASE: decodeURIComponent(db.pathname.slice(1)),
    PGUSER: decodeURIComponent(db.username),
    PGPASSWORD: decodeURIComponent(db.password),
    PGSSLMODE: db.searchParams.get("sslmode") ?? "require",
    PGCONNECT_TIMEOUT: "15",
    PGCLIENTENCODING: "UTF8",
    PGOPTIONS: "-c timezone=UTC -c statement_timeout=30000",
  };
  return (sql) => new Promise((resolve, reject) => {
    const child = execFile("psql", ["-XqAt", "--no-password", "-v", "ON_ERROR_STOP=1"], {
      env: pgEnv, maxBuffer: 16 * 1024 * 1024, timeout: 45_000,
    }, (error, stdout, stderr) => {
      if (error) {
        const code = stderr.match(/ERROR:\s+([0-9A-Z]{5}):/)?.[1];
        reject(new Error(code ? `Storage database query failed (${code})` : "Storage database query failed"));
        return;
      }
      try {
        resolve(stdout.trim().split("\n").filter(Boolean).map((line) => JSON.parse(line)));
      } catch {
        reject(new Error("Storage database returned invalid inventory data"));
      }
    });
    child.stdin.on("error", () => {});
    child.stdin.end(`\\set VERBOSITY verbose\n${sql}\n`);
  });
}

/** Interpolate a hex-encoded value, never an object path or raw JSON into SQL syntax. */
const sqlJson = (value) => `convert_from(decode('${Buffer.from(JSON.stringify(value)).toString("hex")}', 'hex'), 'UTF8')::jsonb`;
// Use version, id, and timestamp because pre-versioned Storage rows can have a null version.
const VERSION = "concat(o.id::text, ':', coalesce(o.version, ''), ':', o.updated_at::text)";

export function createImageCopyDatabase(query) {
  return {
    async inventory({ includeMappings = true } = {}) {
      let after = null;
      const rows = [];
      while (true) {
        const page = await query(`
          select jsonb_build_object(
            'id', o.id, 'bucket', o.bucket_id, 'path', o.name, 'version', ${VERSION},
            'size', case when o.metadata->>'size' ~ '^[0-9]+$' then (o.metadata->>'size')::bigint end,
            'contentType', o.metadata->>'mimetype', 'etag', o.metadata->>'eTag',
            'map', ${includeMappings ? `case when m.id is not null then jsonb_build_object(
              'r2Key', m.r2_key, 'version', m.source_version, 'state', m.copy_state,
              'size', m.byte_size, 'sha256', m.sha256, 'contentType', m.content_type
            ) end` : "null"}
          )
          from storage.objects o
          ${includeMappings ? "left join public.image_object_map m on m.source_bucket = o.bucket_id and m.source_path = o.name" : ""}
          where o.bucket_id in (${SQL_BUCKETS})
            ${after ? `and o.id > ((${sqlJson(after)}) #>> '{}')::uuid` : ""}
          order by o.id limit ${PAGE_SIZE};
        `);
        rows.push(...page);
        if (page.length < PAGE_SIZE) return rows;
        const last = page.at(-1).id;
        if (!last || last === after) throw new Error("Storage inventory did not advance");
        after = last;
      }
    },

    async publish(staged) {
      if (!staged.length) return new Set();
      const payload = staged.map(({ source, r2Key, size, contentType: mime, sha256: hash }) => ({
        id: source.id, bucket: source.bucket, path: source.path, version: source.version,
        old_key: source.map?.r2Key ?? null, old_version: source.map?.version ?? null,
        r2_key: r2Key, size, mime, hash,
      }));
      const result = await query(`
        with requested as (
          select * from jsonb_to_recordset(${sqlJson(payload)}) as r(
            id uuid, bucket text, path text, version text, old_key text, old_version text,
            r2_key text, size bigint, mime text, hash text
          )
        ), eligible as materialized (
          select r.* from requested r join storage.objects o
            on o.id = r.id and o.bucket_id = r.bucket and o.name = r.path
          where ${VERSION} = r.version
          for share of o
        ), published as (
          insert into public.image_object_map as active_map (
            source_bucket, source_path, r2_key, content_type, byte_size, sha256, source_version, copy_state, verified_at
          )
          select e.bucket, e.path, e.r2_key, e.mime, e.size, e.hash, e.version, 'verified', clock_timestamp()
          from eligible e order by e.bucket, e.path
          on conflict (source_bucket, source_path) do update set
            r2_key = excluded.r2_key, content_type = excluded.content_type, byte_size = excluded.byte_size,
            sha256 = excluded.sha256, source_version = excluded.source_version, verified_at = excluded.verified_at
          where active_map.copy_state = 'verified' and active_map.source_version is not null
            and active_map.r2_key = (
              select e.old_key from eligible e where e.bucket = excluded.source_bucket and e.path = excluded.source_path
            )
            and active_map.source_version = (
              select e.old_version from eligible e where e.bucket = excluded.source_bucket and e.path = excluded.source_path
            )
          returning source_bucket, source_path
        )
        select to_jsonb(e.id)
        from eligible e join published p on p.source_bucket = e.bucket and p.source_path = e.path;
      `);
      return new Set(result);
    },
  };
}

function sourceReader(env) {
  const serviceRole = env.REBUILD_SUPABASE_SECRET_OR_SERVICE_ROLE_KEY ?? env.SUPABASE_SERVICE_ROLE_KEY;
  const origin = (env.REBUILD_SUPABASE_URL ?? env.NEXT_PUBLIC_SUPABASE_URL)?.replace(/\/+$/, "");
  if (!serviceRole || !origin) throw new Error("Set REBUILD_SUPABASE_URL and REBUILD_SUPABASE_SECRET_OR_SERVICE_ROLE_KEY");
  const headers = { apikey: serviceRole };
  if (!serviceRole.startsWith("sb_secret_")) headers.Authorization = `Bearer ${serviceRole}`;
  return async (row) => {
    let response;
    try {
      const url = `${origin}/storage/v1/object/authenticated/${row.bucket}/${encodeObjectPath(row.path)}`;
      response = await fetch(url, { headers, redirect: "error", signal: AbortSignal.timeout(120_000) });
    } catch {
      throw new Error("Supabase object read failed");
    }
    if (response.ok) return response;
    await response.body?.cancel().catch(() => {});
    throw new Error(`Supabase object read failed (${response.status})`);
  };
}

/** Derive an opaque UUID from the Storage-assigned random object id and content version. */
function stableR2Key(row, hash, mime) {
  const bytes = sha256(JSON.stringify([row.id, row.version, hash]));
  const uuid = `${bytes.slice(0, 8)}-${bytes.slice(8, 12)}-8${bytes.slice(13, 16)}-8${bytes.slice(17, 20)}-${bytes.slice(20, 32)}`;
  return `${row.bucket}/${uuid}.${TYPES[mime] ?? "bin"}`;
}

function matchesMagic(mime, bytes) {
  if (mime === "image/png") return bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"));
  if (mime === "image/jpeg") return bytes.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex"));
  if (mime === "image/webp") return bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP";
  return true;
}

async function matchesR2(r2, key, size, hash, mime) {
  const response = await r2.get(key);
  if (!response) return false;
  if (contentType(response.headers.get("content-type")) !== mime) {
    await response.body?.cancel().catch(() => {});
    return false;
  }
  let actualSize = 0;
  const digest = createHash("sha256");
  for await (const chunk of response.body ?? []) {
    actualSize += chunk.byteLength;
    if (actualSize > size) return false;
    digest.update(chunk);
  }
  return actualSize === size && digest.digest("hex") === hash;
}

async function sourceBytes(response, size) {
  const bytes = Buffer.alloc(size);
  let offset = 0;
  for await (const chunk of response.body ?? []) {
    if (offset + chunk.byteLength > size) throw new Error("Source exceeds inventory size");
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  if (offset !== size) throw new Error("Source is smaller than inventory size");
  return bytes;
}

async function stage(row, { source, r2 }) {
  if (row.map && (row.map.state !== "verified" || !row.map.version)) return { status: "protected" };
  if (!hasMetadata(row) || row.size > MAX_REST_UPLOAD) throw new Error("Invalid or unsupported source size");
  const response = await source(row);
  const mime = contentType(response.headers.get("content-type"));
  const sourceTag = etag(row.etag);
  if (!mime || (row.contentType && contentType(row.contentType) !== mime)
    || (sourceTag && etag(response.headers.get("etag")) !== sourceTag)) {
    await response.body?.cancel().catch(() => {});
    throw new Error("Source MIME or version differs from inventory");
  }
  const bytes = await sourceBytes(response, row.size);
  if (!matchesMagic(mime, bytes)) throw new Error("Source image format differs from inventory");
  const hash = sha256(bytes);
  const proof = { source: row, size: row.size, contentType: mime, sha256: hash };
  if (row.map?.version === row.version && row.map.size === row.size
    && row.map.sha256 === hash && row.map.contentType === mime
    && await matchesR2(r2, row.map.r2Key, row.size, hash, mime)) {
    return { ...proof, r2Key: row.map.r2Key, status: "reverified" };
  }
  const r2Key = stableR2Key(row, hash, mime);
  const uploaded = await r2.put(r2Key, bytes, mime);
  if (uploaded?.key !== r2Key || Number(uploaded?.size) !== row.size) throw new Error("R2 upload metadata mismatch");
  if (!(await matchesR2(r2, r2Key, row.size, hash, mime))) throw new Error("R2 read-back size, MIME or SHA-256 mismatch");
  return { ...proof, r2Key, status: "staged" };
}

function summarize(rows) {
  const summary = Object.fromEntries(BUCKETS.map((bucket) => [bucket, { objects: 0, bytes: 0, missingSize: 0 }]));
  for (const row of rows) {
    const bucket = summary[row.bucket];
    bucket.objects++;
    if (hasMetadata(row)) bucket.bytes += row.size;
    else bucket.missingSize++;
  }
  return summary;
}

export async function copyImageObjects({ db, source, r2, onProgress = () => {} }) {
  const initial = await db.inventory();
  const verified = new Map();
  const counts = { copied: 0, reverified: 0, protected: 0, conflicts: 0, failed: 0 };
  for (let offset = 0; offset < initial.length; offset += COPY_BATCH) {
    const batch = initial.slice(offset, offset + COPY_BATCH);
    const staged = [];
    for (let index = 0; index < batch.length; index += COPY_WORKERS) {
      const settled = await Promise.allSettled(batch.slice(index, index + COPY_WORKERS).map((row) => stage(row, { source, r2 })));
      for (const result of settled) {
        if (result.status === "rejected") counts.failed++;
        else if (result.value.status === "protected") counts.protected++;
        else if (result.value.status === "staged") staged.push(result.value);
        else {
          verified.set(result.value.source.id, result.value);
          counts.reverified++;
        }
      }
    }
    const published = await db.publish(staged);
    for (const result of staged) {
      if (published.has(result.source.id)) {
        verified.set(result.source.id, result);
        counts.copied++;
      } else counts.conflicts++;
    }
    onProgress({ scanned: offset + batch.length, total: initial.length, ...counts });
  }

  const listed = new Map();
  for await (const object of r2.list()) {
    if (typeof object.key !== "string" || listed.has(object.key) || !Number.isSafeInteger(object.size)) {
      throw new Error("R2 listing contained invalid or duplicate objects");
    }
    listed.set(object.key, object.size);
  }

  const current = await db.inventory();
  const initialVersion = new Map(initial.map((row) => [row.id, row.version]));
  const currentIds = new Set(current.map((row) => row.id));
  const removed = initial.filter((row) => !currentIds.has(row.id)).length;
  const changed = current.filter((row) => initialVersion.get(row.id) !== row.version).length;
  const matching = current.filter((row) => {
    const proof = verified.get(row.id);
    return proof && proof.source.version === row.version && proof.size === row.size
      && row.map?.state === "verified" && row.map.version === row.version
      && row.map.r2Key === proof.r2Key && row.map.size === proof.size && row.map.sha256 === proof.sha256
      && row.map.contentType === proof.contentType && listed.get(proof.r2Key) === proof.size;
  });
  const complete = matching.length === current.length && removed === 0 && changed === 0;
  return {
    complete, ...counts, changed, removed, source: summarize(current), verified: summarize(matching),
    additionalR2Objects: listed.size - matching.length,
  };
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help")) {
    console.log("Usage: node scripts/copy-image-storage-r2.mjs [--apply]");
    console.log("Default: aggregate inventory. --apply: copy, publish, and verify R2 mappings.");
    return;
  }
  if (args.some((arg) => arg !== "--apply")) throw new Error("Unexpected argument; see --help");
  const db = createImageCopyDatabase(psqlRunner(process.env));
  if (!args.includes("--apply")) {
    console.log(JSON.stringify({ source: summarize(await db.inventory({ includeMappings: false })) }));
    return;
  }
  const result = await copyImageObjects({
    db, source: sourceReader(process.env), r2: createR2Client(IMAGE_R2_BUCKET),
    onProgress: (progress) => console.log(JSON.stringify(progress)),
  });
  console.log(JSON.stringify(result));
  if (!result.complete) process.exitCode = 1;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((error) => {
    const message = error instanceof Error ? error.message : "";
    const safe = /^(Set |Storage database |Storage inventory |Unexpected argument|R2 list)/.test(message);
    console.error(safe ? message : "R2 copy failed; consult aggregate progress");
    process.exitCode = 1;
  });
}
