// Server only. Other members' characters on screen (bootstrap/0038): what a sharing maker lets others see.
// Whether one may be drawn with is decided by the database (character-access.ts).
import { createHash } from "node:crypto";
import type { serverSupabase } from "@/lib/supabase/server";
import { publicImageUrl } from "@/lib/feed/public-images";
import type { CastCharacter } from "@/lib/feed/types";
import { authorsFor } from "@/lib/server/creators";
import { logFailure } from "@/lib/server/log";
import { isMissingFeedbackSchema } from "@/lib/server/result-feedback";
import type { CharacterMeta, CharacterWithUrls } from "@/types/character";

type Db = ReturnType<typeof serverSupabase>;
type Row = { id: string; owner: string | null; name: string; ref_path: string; meta: CharacterMeta; created_at: string; updated_at: string };

const FIELDS = "id,owner,name,ref_path,meta,created_at,updated_at";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The newest ones: the ids go in the address of the next request. */
const SAVED_MAX = 200;

/** Before 0038: no table, or no `visibility` column. */
export const isBeforeSharing = (error: { code?: string } | null | undefined) => isMissingFeedbackSchema(error) || error?.code === "42703";

/** The id in /api/public-images/character/…: changes with the picture, and does not tell where it is kept. */
export const characterImageId = (id: string, refPath: string) => `${id}-${createHash("sha256").update(refPath).digest("hex").slice(0, 12)}`;
const imageOf = (row: Pick<Row, "id" | "ref_path">) => publicImageUrl("character", characterImageId(row.id, row.ref_path));

/** No owner id, path, or the maker's own notes from 캐릭터 만들기. */
async function toShared(rows: Row[], saved: (id: string) => boolean): Promise<CharacterWithUrls[]> {
  const makers = await authorsFor(rows.flatMap((row) => row.owner ?? []));
  return rows.map((row) => {
    const { gender, proportions, mainConcept, styleNotes, tags } = row.meta;
    return {
      id: row.id, owner: null, name: row.name, ref_path: "", thumb_path: null,
      meta: { gender, proportions, mainConcept, styleNotes, tags }, created_at: row.created_at, updated_at: row.updated_at,
      ref_url: imageOf(row), thumb_url: imageOf(row),
      shared: { maker: makers.get(row.owner ?? "") ?? null, saved: saved(row.id) },
    };
  });
}

/** Characters this member saved that are shared now, newest saved first. */
export async function savedCharacters(sb: Db, userId: string): Promise<CharacterWithUrls[]> {
  const saves = await sb.from("character_saves").select("character_id").eq("user_id", userId).order("created_at", { ascending: false }).limit(SAVED_MAX);
  if (isBeforeSharing(saves.error)) return [];
  if (saves.error) throw saves.error;
  const ids = (saves.data ?? []).map((save) => save.character_id as string);
  if (!ids.length) return [];
  const found = await sb.from("characters").select(FIELDS).in("id", ids).eq("visibility", "shared").is("deleted_at", null);
  if (found.error) throw found.error;
  const rows = ((found.data ?? []) as Row[]).sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
  return toShared(rows, () => true);
}

/** One shared character of another member, or null. */
export async function openCharacter(sb: Db, userId: string, id: string): Promise<CharacterWithUrls | null> {
  if (!UUID.test(id)) return null;
  const found = await sb.from("characters").select(FIELDS).eq("id", id).neq("owner", userId).eq("visibility", "shared").is("deleted_at", null).maybeSingle();
  if (isBeforeSharing(found.error)) return null;
  if (found.error) throw found.error;
  if (!found.data) return null;
  const save = await sb.from("character_saves").select("character_id").eq("user_id", userId).eq("character_id", id).maybeSingle();
  if (save.error) throw save.error;
  return (await toShared([found.data as Row], () => !!save.data))[0];
}

/**
 * The characters of a public work, for its detail window. A private character in its maker's own work
 * is not mentioned. On an error the work is shown without them.
 */
export async function workCast(sb: Db, generationId: string, workOwner: string, viewer: string | null): Promise<CastCharacter[]> {
  try {
    const links = await sb.from("generation_characters").select("character_id,sort").eq("generation_id", generationId).order("sort");
    if (links.error) throw links.error;
    const ids = [...new Set((links.data ?? []).map((link) => link.character_id as string))];
    if (!ids.length) return [];
    const found = await sb.from("characters").select(`${FIELDS},visibility,deleted_at`).in("id", ids);
    if (isBeforeSharing(found.error)) return [];
    if (found.error) throw found.error;
    const rows = ((found.data ?? []) as (Row & { visibility: string; deleted_at: string | null })[])
      .map((row) => ({ ...row, open: row.visibility === "shared" && !row.deleted_at }))
      .filter((row) => row.open || row.owner !== workOwner)
      .sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
    if (!rows.length) return [];
    const [makers, saves] = await Promise.all([
      authorsFor(rows.flatMap((row) => row.owner ?? [])),
      viewer ? sb.from("character_saves").select("character_id").eq("user_id", viewer).in("character_id", rows.map((row) => row.id)) : null,
    ]);
    if (saves?.error) throw saves.error;
    const saved = new Set((saves?.data ?? []).map((save) => save.character_id as string));
    return rows.map((row): CastCharacter => {
      const maker = makers.get(row.owner ?? "") ?? null;
      if (!row.open) return { state: "closed", maker };
      return { state: row.owner === viewer ? "mine" : saved.has(row.id) ? "saved" : "open", id: row.id, name: row.name, image: imageOf(row), maker };
    });
  } catch (error) {
    logFailure("work characters", error);
    return [];
  }
}
