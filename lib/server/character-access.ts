// Server only. Characters of other members that this member may use (bootstrap/0038).
// The database decides again when a generation is requested; this only looks up what to show or refuse early.
import type { serverSupabase } from "@/lib/supabase/server";
import { isMissingFeedbackSchema as isMissingFunction } from "@/lib/server/result-feedback";

export type SharedCharacter = { id: string; name: string; ref_path: string; meta: unknown };

/** `ids` are the ones not found among the member's own. Asks nothing when there are none; empty before 0038. */
export async function sharedCharacters(sb: ReturnType<typeof serverSupabase>, userId: string, ids: string[]): Promise<SharedCharacter[]> {
  if (!ids.length) return [];
  const { data, error } = await sb.rpc("shared_characters_for", { p_user: userId, p_ids: ids });
  if (isMissingFunction(error)) return [];
  if (error) throw error;
  return (data ?? []) as SharedCharacter[];
}
