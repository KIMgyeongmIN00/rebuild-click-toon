// The owner's own title for a finished result (내 작품). Client and server share the
// rule; the database repeats it (bootstrap/0018). A public result (visibility not private) shows it in the feed, popular chart,
// detail window and profile; a private one stays with the owner (lib/server/feed.ts publicTitles).
import { z } from "zod";

export const RESULT_TITLE_MAX = 40;

// Control characters and the Unicode line and paragraph separators.
const FORBIDDEN = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;

/** Trimmed, one line, up to 40 characters (code points, as Postgres counts). Empty becomes null. */
export const resultTitleSchema = z.string().trim()
  .refine((value) => !FORBIDDEN.test(value) && [...value].length <= RESULT_TITLE_MAX)
  .transform((value) => value || null);

/** True while 0018 is not applied: Postgres (42703) on select, PostgREST (PGRST204) on update. */
export function isMissingTitleColumn(error: { code?: string; message?: string } | null): boolean {
  return !!error && (error.code === "42703" || error.code === "PGRST204") && /\btitle\b/.test(error.message ?? "");
}
