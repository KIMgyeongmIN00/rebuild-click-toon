// Shared test double for R2-only image storage: an in-memory R2 bucket (the
// CLICKTOON_IMAGES binding) plus the image_object_map table and the three
// database functions lib/storage/images.ts calls. Not a test file (no test- prefix).
const ID = (n) => `20000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const EXT = { "image/webp": "webp", "image/jpeg": "jpg", "image/png": "png" };

function likeRegExp(pattern) {
  // PostgREST like: % is a wildcard, backslash escapes % _ and backslash.
  let source = "";
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === "\\" && i + 1 < pattern.length) source += pattern[++i].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    else if (c === "%") source += ".*";
    else source += c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${source}$`);
}

function createImageStore() {
  const store = {
    objects: new Map(), // r2 key -> Uint8Array
    rows: [], // image_object_map rows
    reads: [], // { bucket, path } looked up by logical path
    r2Gets: [],
    publishes: [], // { bucket, path, bytes, contentType, upsert }
    tombstones: [], // "bucket:path"
    seq: 0,
    etag: '"r2-v1"',
    beforePublish: async () => {},
    onTombstone: () => {},
    failR2Delete: () => false,
  };

  store.seed = (bucket, path, bytes = new Uint8Array([1, 2, 3]), contentType = "image/png", extra = {}) => {
    const n = ++store.seq;
    const key = `${bucket}/${ID(1000 + n)}.${EXT[contentType] ?? "bin"}`;
    store.objects.set(key, Uint8Array.from(bytes));
    const row = { id: ID(n), source_bucket: bucket, source_path: path, r2_key: key, content_type: contentType, copy_state: "verified", ...extra };
    store.rows.push(row);
    return row;
  };
  store.row = (bucket, path) => store.rows.find((r) => r.source_bucket === bucket && r.source_path === path);
  /** "bucket:path" of every logical image that is verified and still has its R2 object. */
  store.live = () => store.rows.filter((r) => r.copy_state === "verified" && r.r2_key && store.objects.has(r.r2_key))
    .map((r) => `${r.source_bucket}:${r.source_path}`).sort();

  store.r2 = {
    get: async (key) => {
      store.r2Gets.push(key);
      const object = store.objects.get(key);
      if (!object) return null;
      return { body: new Response(object).body, size: object.length, httpEtag: store.etag };
    },
    put: async (key, value) => { store.objects.set(key, Uint8Array.from(value)); },
    delete: async (keys) => {
      for (const key of [keys].flat()) {
        if (store.failR2Delete(key)) throw new Error("R2 delete failed");
        store.objects.delete(key);
      }
    },
  };
  store.cloudflare = { env: { CLICKTOON_IMAGES: store.r2 } };

  store.from = () => {
    const filters = [];
    const eqs = {};
    let update = null;
    let limit = Infinity;
    let orderBy = null;
    const rows = () => {
      let found = store.rows.filter((row) => filters.every((keep) => keep(row)));
      if (orderBy) found = [...found].sort((a, b) => String(a[orderBy]).localeCompare(String(b[orderBy])));
      return found.slice(0, limit);
    };
    const chain = {
      select: () => chain,
      eq: (col, value) => { eqs[col] = value; filters.push((row) => row[col] === value); return chain; },
      in: (col, values) => { filters.push((row) => values.includes(row[col])); return chain; },
      like: (col, pattern) => { const re = likeRegExp(pattern); filters.push((row) => re.test(row[col])); return chain; },
      not: (col, op, value) => { filters.push((row) => !(op === "is" && value === null ? row[col] == null : false)); return chain; },
      order: (col) => { orderBy = col; return chain; },
      limit: (n) => { limit = n; return chain; },
      update: (patch) => { update = patch; return chain; },
      maybeSingle: async () => {
        if (eqs.source_bucket && eqs.source_path) store.reads.push({ bucket: eqs.source_bucket, path: eqs.source_path });
        return { data: rows()[0] ?? null, error: null };
      },
      then: (resolve) => {
        const found = rows();
        if (update) { found.forEach((row) => Object.assign(row, update)); return resolve({ data: null, error: null }); }
        return resolve({ data: found, error: null });
      },
    };
    return chain;
  };

  /** Returns undefined for functions this store does not own. */
  store.rpc = (name, args) => {
    if (name === "private_image_source") {
      return { maybeSingle: async () => {
        const row = store.rows.find((r) => r.id === args.p_id && r.source_path.startsWith(`${args.p_owner}/`) && r.copy_state === "verified");
        return { data: row ?? null, error: null };
      } };
    }
    if (name === "publish_image_object") {
      return { single: async () => {
        const bytes = store.objects.get(args.p_r2_key);
        await store.beforePublish({ bucket: args.p_bucket, path: args.p_path, bytes, args });
        const prior = store.row(args.p_bucket, args.p_path);
        const published = !prior || (prior.copy_state !== "deleted" && args.p_upsert);
        const previous = prior?.r2_key ?? null;
        if (published) {
          const next = { source_bucket: args.p_bucket, source_path: args.p_path, r2_key: args.p_r2_key, content_type: args.p_content_type, copy_state: "verified" };
          if (prior) Object.assign(prior, next);
          else store.rows.push({ id: ID(++store.seq), ...next });
          store.publishes.push({ bucket: args.p_bucket, path: args.p_path, bytes, contentType: args.p_content_type, upsert: args.p_upsert });
        }
        return { data: { published, previous_r2_key: previous }, error: null };
      } };
    }
    if (name === "tombstone_image_objects") {
      const keys = [];
      for (const path of args.p_paths) {
        store.tombstones.push(`${args.p_bucket}:${path}`);
        store.onTombstone(args.p_bucket, path);
        const row = store.row(args.p_bucket, path);
        if (!row) continue;
        row.copy_state = "deleted";
        if (row.r2_key) keys.push(row.r2_key);
      }
      return Promise.resolve({ data: keys, error: null });
    }
    return undefined;
  };

  return store;
}

module.exports = { createImageStore };
