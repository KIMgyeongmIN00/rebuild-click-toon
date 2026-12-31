// Server only. The genre of a finished picture and the record of whose work it was made from (bootstrap/0034).
// Both are extras: publishing and generating succeed exactly as before when they fail or 0034 is missing.
import { z } from "zod";
import { serverSupabase } from "@/lib/supabase/server";
import { genreOfCharacter, type GenreId } from "@/lib/feed/genres";
import { isMissingFeedbackSchema as isMissingFunction } from "@/lib/server/result-feedback";
import { sharedCharacters } from "@/lib/server/character-access";
import { logFailure } from "@/lib/server/log";

/** True while 0034 is not applied: Postgres (42703) on select, PostgREST (PGRST204) on update. */
export function isMissingGenreColumn(error: { code?: string; message?: string } | null): boolean {
  return !!error && (error.code === "42703" || error.code === "PGRST204") && /\bgenre\b/.test(error.message ?? "");
}

/**
 * Saves the author's choice, or fills an empty genre from the first character when the work becomes
 * public. The genre now stored; undefined when it is not known.
 */
export async function saveGenre(owner: string, id: string, chosen: GenreId | null | undefined, isPublic: boolean): Promise<GenreId | null | undefined> {
  const sb = serverSupabase();
  try {
    let next = chosen;
    if (next === undefined) {
      const { data, error } = await sb.from("generations").select("genre,character_id").eq("id", id).eq("owner", owner).maybeSingle();
      if (error) { if (!isMissingGenreColumn(error)) logFailure("work genre", error); return undefined; }
      if (!data || data.genre || !isPublic) return data?.genre ?? null;
      const character = await sb.from("characters").select("meta").eq("id", data.character_id).eq("owner", owner).maybeSingle();
      const [shared] = character.data ? [] : await sharedCharacters(sb, owner, [data.character_id]);
      next = genreOfCharacter(character.data?.meta ?? shared?.meta);
      if (!next) return null;
    }
    const { error } = await sb.from("generations").update({ genre: next }).eq("id", id).eq("owner", owner);
    if (!error) return next;
    if (!isMissingGenreColumn(error)) logFailure("work genre", error);
  } catch (error) {
    logFailure("work genre", error);
  }
  return undefined;
}

/** What a generation request says about the public work it started from. */
export const followSourceSchema = z.object({
  kind: z.enum(["result", "pose"]), id: z.string().uuid(), mode: z.enum(["full", "composition"]),
  characterChanged: z.boolean(), edited: z.boolean(),
}).strict();
export type FollowSource = z.infer<typeof followSourceSchema>;

/** After the job is accepted. The database checks that the work is public and someone else's. */
export async function recordFollow(owner: string, generationId: string, source: FollowSource): Promise<void> {
  try {
    const { error } = await serverSupabase().rpc("record_generation_follow", {
      p_owner: owner, p_generation: generationId, p_source_kind: source.kind, p_source_id: source.id,
      p_mode: source.mode, p_character_changed: source.characterChanged, p_edited: source.edited,
    });
    if (error && !isMissingFunction(error)) logFailure("generation follow", error, { generationId });
  } catch (error) {
    logFailure("generation follow", error, { generationId });
  }
}
