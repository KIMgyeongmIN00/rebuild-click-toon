import { createClient, SupabaseClient } from "@supabase/supabase-js";

let cached: SupabaseClient | null = null;

export function serverSupabase(): SupabaseClient {
  if (cached) return cached;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    throw new Error(
      "Supabase server credentials missing — set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local",
    );
  }
  cached = createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  return cached;
}

export const REF_BUCKET = "refs";
export const RESULT_BUCKET = "results";

export async function signedUrl(
  bucket: string,
  path: string,
  expiresInSec = 60 * 60,
): Promise<string> {
  const sb = serverSupabase();
  const { data, error } = await sb.storage
    .from(bucket)
    .createSignedUrl(path, expiresInSec);
  if (error || !data) throw error ?? new Error("Failed to sign url");
  return data.signedUrl;
}

/**
 * Fetches a private Storage object with the service role, unbuffered: the body is a
 * stream the caller can hand straight to its own Response (one Worker subrequest, little
 * CPU even for a large picture). `ifNoneMatch` is passed on so Storage can answer 304.
 * For server routes that proxy a public picture without revealing its path.
 */
export async function storageObject(bucket: string, path: string, ifNoneMatch?: string | null): Promise<Response> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) throw new Error("Supabase server credentials missing");
  const encoded = path.split("/").map(encodeURIComponent).join("/");
  const headers: Record<string, string> = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` };
  if (ifNoneMatch) headers["If-None-Match"] = ifNoneMatch;
  return fetch(`${url}/storage/v1/object/authenticated/${encodeURIComponent(bucket)}/${encoded}`, { headers, cache: "no-store" });
}

/**
 * Signs many paths in one request. Lists must use this instead of one
 * signedUrl per row: each signedUrl is a Worker subrequest, and a request
 * may only make a limited number of them (50 on Workers Free).
 * Paths that fail to sign map to null.
 */
export async function signedUrls(
  bucket: string,
  paths: (string | null | undefined)[],
  expiresInSec = 60 * 60,
): Promise<Map<string, string | null>> {
  const unique = Array.from(new Set(paths.filter((path): path is string => !!path)));
  const urls = new Map<string, string | null>();
  if (!unique.length) return urls;
  const { data, error } = await serverSupabase().storage
    .from(bucket)
    .createSignedUrls(unique, expiresInSec);
  if (error || !data) throw error ?? new Error("Failed to sign urls");
  for (const item of data) if (item.path) urls.set(item.path, item.error ? null : item.signedUrl);
  return urls;
}
