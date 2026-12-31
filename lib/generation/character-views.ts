// Server only. Picks the back picture of a character when the scene shows its back.
// The side picture is not sent: it faces one way, and the drawn profile followed it instead of the
// mannequin (real calls, 2026-12-30). The front picture alone gave the right profile.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { PoseState } from "@/types/pose";
import type { Facing } from "@/lib/providers/scene-analysis";
import { figureGeometry } from "@/lib/generation/scene-facing";

export type CharacterView = "back";
export type ViewReference = { characterIndex: number; view: CharacterView; path: string };

export function viewOf(facing: Facing): CharacterView | null {
  return facing === "back" || facing.startsWith("back_") ? "back" : null;
}

/**
 * At most one extra picture per character. A character seen from two different sides gets none.
 * `ids` are the characters of an accepted generation: the database checked then that the member may use them.
 */
export async function characterViews(sb: SupabaseClient, pose: PoseState, ids: string[]): Promise<ViewReference[]> {
  const wanted = ids.flatMap((id, characterIndex) => {
    const views = new Set(pose.figures.filter((figure) => figure.characterId === id).map((figure) => viewOf(figureGeometry(figure, pose.camera).body.facing)));
    const [view] = views;
    return views.size === 1 && view ? [{ id, characterIndex, view }] : [];
  });
  if (!wanted.length) return [];
  const { data, error } = await sb.from("character_assets").select("character_id,path")
    .in("character_id", wanted.map(({ id }) => id)).eq("kind", "back").order("created_at", { ascending: false })
    .retry(false); // optional: a slow retry would hold up the generation
  if (error) throw error;
  return wanted.flatMap(({ id, characterIndex, view }) => {
    const asset = data?.find((row) => row.character_id === id);
    return asset ? [{ characterIndex, view, path: asset.path as string }] : [];
  });
}
