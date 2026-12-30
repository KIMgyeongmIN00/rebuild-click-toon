// Server only. The pictures of a member's own drawing style (bootstrap/0036).
import type { SupabaseClient } from "@supabase/supabase-js";
import { isMissingFeedbackSchema as isMissingSchema } from "@/lib/server/result-feedback";

/** The style's picture paths; null when the member has no such style (or 0036 is not applied). */
export async function drawingStylePaths(sb: SupabaseClient, owner: string, id: string): Promise<string[] | null> {
  const { data, error } = await sb.from("drawing_styles").select("paths").eq("id", id).eq("owner", owner).maybeSingle();
  if (error && !isMissingSchema(error)) throw error;
  return data?.paths?.length ? data.paths as string[] : null;
}
