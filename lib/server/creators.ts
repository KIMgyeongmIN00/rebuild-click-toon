// Server only. Public creator profiles (QA-10): authors on feed items and /creators/{id}.
import { serverSupabase } from "@/lib/supabase/server";
import { publicImageUrl, PUBLIC_AVATAR_PATH } from "@/lib/feed/public-images";
import { PUBLIC_ID, toPublicAuthor, type PublicAuthor } from "@/lib/feed/creator";

/** Profile pictures can be read through the public image route. */
export const AVATAR_BUCKET = "avatars";

export type CreatorRow = { user_id: string; public_id: string; nickname: string | null; avatar_path: string | null };

/** Public URL of a stored profile picture. The path holds the public id and a random name, never the user id. */
export function avatarUrl(path: string | null): string | null {
  if (!path || !PUBLIC_AVATAR_PATH.test(path)) return null;
  return publicImageUrl("avatar", path.replace("/", "-"));
}

export const authorOf = (row: CreatorRow): PublicAuthor => toPublicAuthor(row, avatarUrl(row.avatar_path));

/**
 * Public authors for the owners on a page, keyed by owner id (the key stays on the server).
 * Creates missing profile rows. Any failure — e.g. migration 0012 not applied yet — gives
 * an empty map, and the cards fall back to "클릭툰 작가" without a link.
 */
export async function authorsFor(owners: readonly string[]): Promise<Map<string, PublicAuthor>> {
  const unique = [...new Set(owners.filter(Boolean))].slice(0, 100);
  const authors = new Map<string, PublicAuthor>();
  if (!unique.length) return authors;
  try {
    const { data, error } = await serverSupabase().rpc("ensure_creator_profiles", { p_users: unique });
    if (error) { console.error("[creators] authors", error.message); return authors; }
    for (const row of (data ?? []) as CreatorRow[]) authors.set(row.user_id, authorOf(row));
  } catch (error) {
    console.error("[creators] authors", error instanceof Error ? error.message : error);
  }
  return authors;
}

/** The profile row for a public id, or null (unknown id, bad shape or no table yet). */
export async function creatorByPublicId(publicId: string): Promise<CreatorRow | null> {
  if (!PUBLIC_ID.test(publicId)) return null;
  const { data, error } = await serverSupabase().from("creator_profiles")
    .select("user_id,public_id,nickname,avatar_path").eq("public_id", publicId).maybeSingle();
  if (error) { console.error("[creators] lookup", error.message); return null; }
  return (data as CreatorRow | null) ?? null;
}

/** My own profile, made if missing. */
export async function myCreatorRow(userId: string): Promise<CreatorRow | null> {
  const { data, error } = await serverSupabase().rpc("ensure_creator_profiles", { p_users: [userId] });
  if (error) { console.error("[creators] me", error.message); return null; }
  return ((data ?? []) as CreatorRow[]).find((row) => row.user_id === userId) ?? null;
}

/** Random hex for avatar file names, so a removed picture's URL cannot be guessed back. */
export function randomHex(bytes: number): string {
  const values = crypto.getRandomValues(new Uint8Array(bytes));
  return Array.from(values, (value) => value.toString(16).padStart(2, "0")).join("");
}
