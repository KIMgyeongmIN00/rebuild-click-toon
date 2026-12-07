// Server only. The application DB keeps its logical image paths; the Worker uses
// separate opaque R2 keys. Only trusted routes and jobs call these helpers.
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { serverSupabase, signedUrl, signedUrls, storageObject } from "@/lib/supabase/server";

type R2Image = {
  body: ReadableStream<Uint8Array>;
  size: number;
  httpEtag: string;
  httpMetadata?: { contentType?: string };
};

type ImageR2Bucket = {
  get(key: string): Promise<R2Image | null>;
  put(key: string, data: ArrayBuffer | Uint8Array, options: { httpMetadata: { contentType: string } }): Promise<unknown>;
  delete(key: string | string[]): Promise<void>;
};

type Mapping = {
  id: string;
  source_bucket: string;
  source_path: string;
  r2_key: string | null;
  source_version: string | null;
  content_type: string | null;
  copy_state: "verified" | "deleted";
};

const MAP_FIELDS = "id,source_bucket,source_path,r2_key,source_version,content_type,copy_state";
const IMAGE_LINK_BATCH_SIZE = 40;
const EMPTY_IMAGE = () => new Response(null, { status: 404 });

function r2Bucket(): ImageR2Bucket | undefined {
  try {
    return (getCloudflareContext().env as { CLICKTOON_IMAGES?: ImageR2Bucket }).CLICKTOON_IMAGES;
  } catch {
    // Next dev runs without Worker bindings.
    return undefined;
  }
}

function responseOf(object: R2Image, type: string | null | undefined, ifNoneMatch?: string | null): Response {
  const headers = {
    "Content-Type": type ?? object.httpMetadata?.contentType ?? "application/octet-stream",
    "Content-Length": String(object.size),
    ETag: object.httpEtag,
  };
  if (ifNoneMatch?.split(",").some((tag) => tag.trim() === "*" || tag.trim().replace(/^W\//, "") === object.httpEtag)) {
    void object.body.cancel().catch(() => {});
    return new Response(null, { status: 304, headers: { ETag: object.httpEtag } });
  }
  return new Response(object.body, { headers });
}

async function readMappedImage(r2: ImageR2Bucket, map: Mapping, ifNoneMatch?: string | null): Promise<Response> {
  if (map.copy_state === "deleted") return EMPTY_IMAGE();
  const object = map.r2_key ? await r2.get(map.r2_key).catch(() => null) : null;
  if (object) return responseOf(object, map.content_type, ifNoneMatch);
  // Native writes have no matching Supabase revision. Serving a legacy object
  // in that case would undo an overwrite when R2 is temporarily unavailable.
  return map.source_version
    ? storageObject(map.source_bucket, map.source_path, ifNoneMatch)
    : EMPTY_IMAGE();
}

export async function readImage(bucket: string, path: string, ifNoneMatch?: string | null): Promise<Response> {
  const r2 = r2Bucket();
  if (!r2) return storageObject(bucket, path, ifNoneMatch);
  const { data, error } = await serverSupabase().from("image_object_map").select(MAP_FIELDS)
    .eq("source_bucket", bucket).eq("source_path", path).maybeSingle();
  if (error) throw new Error("Image mapping lookup failed");
  return data ? readMappedImage(r2, data as Mapping, ifNoneMatch) : storageObject(bucket, path, ifNoneMatch);
}

export async function readPrivateImage(owner: string, id: string, ifNoneMatch?: string | null): Promise<Response> {
  const { data, error } = await serverSupabase().rpc("private_image_source", { p_id: id, p_owner: owner }).maybeSingle();
  if (error) throw new Error("Private image lookup failed");
  const map = data as Mapping | null;
  if (!map) return EMPTY_IMAGE();
  const r2 = r2Bucket();
  if (r2) return readMappedImage(r2, map, ifNoneMatch);
  return map.source_version ? storageObject(map.source_bucket, map.source_path, ifNoneMatch) : EMPTY_IMAGE();
}

export async function downloadImage(bucket: string, path: string): Promise<{ data: Blob | null; error: Error | null }> {
  if (!r2Bucket()) return serverSupabase().storage.from(bucket).download(path);
  try {
    const response = await readImage(bucket, path);
    if (response.ok) return { data: await response.blob(), error: null };
    void response.body?.cancel().catch(() => {});
  } catch {
    // Do not attach backend paths to generation audit messages.
  }
  return { data: null, error: new Error("Image download failed") };
}

/** Curated keys come from the service-only catalog, and cannot name user objects. */
export async function downloadCuratedImage(key: string): Promise<{ data: Blob | null; error: Error | null }> {
  const r2 = r2Bucket();
  if (r2 && /^curated\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|jpeg|webp)$/.test(key)) {
    const object = await r2.get(key).catch(() => null);
    if (object) return { data: await responseOf(object, null).blob(), error: null };
  }
  return { data: null, error: new Error("Curated image unavailable") };
}

const MIME_EXT: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };
type UploadOptions = { contentType: string; upsert: boolean; cacheControl?: string };

export async function uploadImage(
  bucket: string,
  path: string,
  bytes: Uint8Array,
  options: UploadOptions,
): Promise<{ error: Error | null }> {
  const sb = serverSupabase();
  const r2 = r2Bucket();
  if (!r2) return sb.storage.from(bucket).upload(path, bytes, options);
  const contentType = options.contentType.split(";")[0].trim().toLowerCase();
  const key = `${bucket}/${crypto.randomUUID()}.${MIME_EXT[contentType] ?? "bin"}`;
  const failure = { error: new Error("Image upload failed") };
  try {
    const hash = await crypto.subtle.digest("SHA-256", Uint8Array.from(bytes));
    const sha256 = Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
    await r2.put(key, bytes, { httpMetadata: { contentType } });
    const { data, error } = await sb.rpc("publish_image_object", {
      p_bucket: bucket, p_path: path, p_r2_key: key, p_content_type: contentType,
      p_size: bytes.byteLength, p_sha256: sha256, p_upsert: options.upsert,
    }).single();
    // A transport error can hide a committed DB pointer. Leave the new object
    // for reconciliation in that case so the pointer can never become broken.
    if (error || !data) return failure;
    const row = data as { published: boolean; previous_r2_key: string | null };
    const replaced = row.published ? row.previous_r2_key : key;
    if (replaced) await r2.delete(replaced).catch(() => console.error("[image storage] superseded object cleanup failed"));
    return row.published ? { error: null } : failure;
  } catch {
    return failure;
  }
}

export async function copyImage(bucket: string, from: string, to: string): Promise<{ error: Error | null }> {
  if (!r2Bucket()) return serverSupabase().storage.from(bucket).copy(from, to);
  const { data, error } = await downloadImage(bucket, from);
  if (!data || error) return { error: error ?? new Error("Image copy source unavailable") };
  return uploadImage(bucket, to, new Uint8Array(await data.arrayBuffer()), { contentType: data.type, upsert: false });
}

export async function removeImages(bucket: string, paths: string[]): Promise<{ error: Error | null }> {
  const sb = serverSupabase();
  const unique = [...new Set(paths.filter(Boolean))];
  if (!unique.length) return { error: null };
  const r2 = r2Bucket();
  if (!r2) return sb.storage.from(bucket).remove(unique);
  try {
    const { data, error } = await sb.rpc("tombstone_image_objects", { p_bucket: bucket, p_paths: unique });
    if (error) throw error;
    const keys = ((data ?? []) as (string | null)[]).filter((key): key is string => !!key);
    if (keys.length) await r2.delete(keys);
    const legacy = await sb.storage.from(bucket).remove(unique);
    if (legacy.error) throw legacy.error;
    if (keys.length) {
      const { error: clearError } = await sb.from("image_object_map").update({ r2_key: null })
        .eq("source_bucket", bucket).eq("copy_state", "deleted").in("r2_key", keys);
      if (clearError) throw clearError;
    }
    return { error: null };
  } catch {
    return { error: new Error("Image deletion incomplete") };
  }
}

/** Folder cleanup must include R2-native objects even when Supabase lists no files. */
export async function mappedFolderPaths(bucket: string, folder: string, limit: number): Promise<string[]> {
  if (!r2Bucket()) return [];
  const prefix = `${folder}/`;
  const escaped = prefix.replace(/[%_\\]/g, "\\$&");
  const { data, error } = await serverSupabase().from("image_object_map").select("source_path")
    .eq("source_bucket", bucket).like("source_path", escaped + "%").not("r2_key", "is", null)
    .order("source_path").limit(limit);
  if (error) throw new Error("Image folder lookup failed");
  return (data ?? []).flatMap(({ source_path }) => source_path.startsWith(prefix) ? [source_path as string] : []);
}

export async function imageUrls(bucket: string, paths: (string | null | undefined)[]): Promise<Map<string, string | null>> {
  const unique = [...new Set(paths.filter((path): path is string => !!path))];
  if (!r2Bucket()) return signedUrls(bucket, unique);
  const urls = new Map<string, string | null>();
  if (!unique.length) return urls;
  const sb = serverSupabase();
  const batches = [];
  // PostgREST encodes this filter in the URL, so split full pose and result lists.
  for (let start = 0; start < unique.length; start += IMAGE_LINK_BATCH_SIZE) {
    batches.push(sb.from("image_object_map").select("id,source_path,copy_state")
      .eq("source_bucket", bucket).in("source_path", unique.slice(start, start + IMAGE_LINK_BATCH_SIZE)));
  }
  for (const { data, error } of await Promise.all(batches)) {
    if (error) throw new Error("Image link lookup failed");
    for (const row of data ?? []) {
      urls.set(row.source_path, row.copy_state === "verified" ? `/api/private-images/${row.id}` : null);
    }
  }
  // Existing files can still be signed while their copy is pending.
  const legacy = unique.filter((path) => !urls.has(path));
  if (legacy.length) {
    for (const [path, url] of await signedUrls(bucket, legacy)) urls.set(path, url);
  }
  return urls;
}

export async function imageUrl(bucket: string, path: string): Promise<string> {
  if (!r2Bucket()) return signedUrl(bucket, path);
  const url = (await imageUrls(bucket, [path])).get(path);
  if (!url) throw new Error("Image link unavailable");
  return url;
}
