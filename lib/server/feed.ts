import { figureSchema, poseStateSchema } from "@/types/pose";
import { serverSupabase } from "@/lib/supabase/server";
import { toPublicEntry, withoutCharacters, type SavedPoseRow } from "@/lib/server/saved-poses";
import { publicImageUrl } from "@/lib/feed/public-images";
import { aspectToRatio } from "@/lib/feed/card-box";
import { authorsFor } from "@/lib/server/creators";
import { toCreatorWork, type CreatorWork } from "@/lib/feed/creator";
import type { FeedDetail, FeedItem, ResultFeedItem, ResultSettings } from "@/lib/feed/types";
import { PAINT_STYLES, TONES } from "@/lib/pose/paint-styles";
import { logFailure } from "@/lib/server/log";
import { workCast } from "@/lib/server/shared-characters";
import { isMissingTitleColumn } from "@/lib/generation/title";

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** An ISO time as the API sent it in `next` (Postgres timestamptz, microseconds kept); null for anything else. */
const ISO_TIME = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}(:?\d{2})?)$/;
export const cursorTime = (raw: string | null): string | null =>
  raw && ISO_TIME.test(raw) && !Number.isNaN(Date.parse(raw.replace(" ", "T"))) ? raw : null;

type Counts = { uses: number; likes: number; liked: boolean; mine: boolean };

/** Adds the public author to each item. Owner ids are only the lookup key; they are not copied. */
export async function withAuthors<T extends FeedItem>(items: T[], owners: string[]): Promise<T[]> {
  const authors = await authorsFor(owners);
  return items.map((item, index) => ({ ...item, author: authors.get(owners[index]) ?? null }));
}

/**
 * Whether /feed/{slug} has something public to show: a home example (`ex-<id>`), or a
 * public finished result or public saved pose. The page answers 404 otherwise.
 * Two id-only lookups; the detail itself is still loaded by the browser.
 */
export async function feedSlugExists(slug: string, exampleIds: readonly string[]): Promise<boolean> {
  if (slug.startsWith("ex-")) return exampleIds.includes(slug.slice(3));
  if (!UUID.test(slug)) return false;
  const sb = serverSupabase();
  const [result, pose] = await Promise.all([
    sb.from("generations").select("id").eq("id", slug).neq("visibility", "private").eq("status", "done").maybeSingle(),
    sb.from("saved_poses").select("id").eq("id", slug).is("deleted_at", null).neq("visibility", "private").maybeSingle(),
  ]);
  // A lookup error is not proof that it is gone: let the page try.
  if (result.error || pose.error) return true;
  return !!(result.data || pose.data);
}

/** Reads what it can from a generation's stored scene; missing or older values become null. */
export function resultScene(pose: unknown): Pick<ResultFeedItem, "figures" | "camera" | "settings"> {
  const raw = (pose && typeof pose === "object" ? pose : {}) as Record<string, unknown>;
  const pick = <K extends keyof typeof poseStateSchema.shape>(key: K) => {
    if (!(key in raw)) return null;
    const parsed = poseStateSchema.shape[key].safeParse(raw[key]);
    return parsed.success ? parsed.data : null;
  };
  const figures = Array.isArray(raw.figures)
    ? raw.figures.flatMap((figure) => { const parsed = figureSchema.safeParse(figure); return parsed.success ? [{ ...parsed.data, characterId: null }] : []; })
    : [];
  const settings: ResultSettings = {
    style: (pick("style") ?? null) as ResultSettings["style"],
    aspect: pick("aspect") as ResultSettings["aspect"],
    light: pick("light2d") as ResultSettings["light"],
    distortion: pick("distortion") as ResultSettings["distortion"],
    renderMode: pick("renderMode") as ResultSettings["renderMode"],
    background: pick("background") as ResultSettings["background"],
    ...(pick("drawingStyleId") ? { ownStyle: true as const } : {}),
  };
  // The author's own style cannot be used by anyone else: the plain style of the same coloring type stands in.
  if (settings.ownStyle && settings.style) settings.style = TONES[PAINT_STYLES[settings.style].tone].defaultStyle;
  return { figures, camera: pick("camera") as ResultFeedItem["camera"], settings };
}

export type ResultRow = { id: string; owner: string; pose: unknown; result_path: string | null; visibility: string; created_at: string; published_at?: string | null; title?: string | null };

/**
 * Titles of public finished results, one query for all ids (the feed RPCs do not return it).
 * Private results are never read, so their titles cannot leave through a public answer.
 * Before 0018 or on an error the map is empty and the screens show the automatic name.
 */
export async function publicTitles(ids: string[]): Promise<Map<string, string>> {
  const titles = new Map<string, string>();
  const wanted = [...new Set(ids)].filter((id) => UUID.test(id));
  if (!wanted.length) return titles;
  try {
    const { data, error } = await serverSupabase().from("generations").select("id,title")
      .in("id", wanted).neq("visibility", "private").eq("status", "done");
    if (error) {
      if (!isMissingTitleColumn(error)) logFailure("feed titles", error);
      return titles;
    }
    for (const row of (data ?? []) as { id: string; title: string | null }[]) {
      const title = row.title?.trim();
      if (title) titles.set(row.id, title);
    }
  } catch (error) {
    // A title is a nicety: the feed still answers with the automatic names.
    logFailure("feed titles", error);
  }
  return titles;
}

/**
 * A public result for the feed, popular chart, detail and profile. The picture is the
 * /api/public-images route, never a signed URL (its path holds a character id), so this
 * makes no storage request.
 */
export async function toResultItem(row: ResultRow, counts: Counts): Promise<ResultFeedItem> {
  const scene = resultScene(row.pose);
  return {
    kind: "result", id: row.id,
    image: row.result_path ? publicImageUrl("result", row.id) : null,
    aspect: aspectToRatio(scene.settings.aspect),
    createdAt: Date.parse(row.published_at ?? row.created_at),
    visibility: row.visibility === "with_image" ? "with_image" : "composition",
    title: row.title?.trim() || null,
    ...scene, tags: [], ...counts,
  };
}

export async function toPoseItem(row: SavedPoseRow, counts: Counts): Promise<FeedItem> {
  const entry = withoutCharacters(toPublicEntry({ ...row, collection_id: null }));
  return { ...entry, collectionId: null, kind: "pose", ...counts };
}

const PUBLIC_RESULT_COLUMNS = "id,owner,pose,result_path,visibility,created_at,published_at,extra_prompt,status";

/** One public item for /feed/{id}: a public result or a public saved pose. null when it is private or gone. */
export async function feedDetail(id: string, viewer: string | null): Promise<FeedDetail | null> {
  if (!UUID.test(id)) return null;
  const sb = serverSupabase();
  const since = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const result = await sb.from("generations").select(PUBLIC_RESULT_COLUMNS).eq("id", id).neq("visibility", "private").eq("status", "done").maybeSingle();
  if (result.data?.result_path) {
    const row = result.data as ResultRow & { extra_prompt: string | null };
    const [likes, liked, uses, characters] = await Promise.all([
      sb.from("generation_likes").select("user_id", { head: true, count: "exact" }).eq("generation_id", id),
      viewer ? sb.from("generation_likes").select("user_id", { head: true, count: "exact" }).eq("generation_id", id).eq("user_id", viewer) : null,
      sb.from("composition_uses").select("id", { head: true, count: "exact" }).eq("composition_key", `result:${id}`).gt("created_at", since),
      workCast(sb, id, row.owner, viewer),
    ]);
    const title = (await publicTitles([id])).get(id) ?? null;
    const [item] = await withAuthors([await toResultItem({ ...row, title }, { likes: likes.count ?? 0, liked: !!liked?.count, uses: uses.count ?? 0, mine: viewer === row.owner })], [row.owner]);
    const promptHidden = row.visibility !== "with_image";
    return { ...item, extraPrompt: promptHidden ? null : (row.extra_prompt?.trim() || null), promptHidden, characters };
  }
  const pose = await sb.from("saved_poses").select("id,owner,name,scope,data,tags,collection_id,thumb_path,visibility,result_generation_id,created_at,description")
    .eq("id", id).is("deleted_at", null).neq("visibility", "private").maybeSingle();
  if (!pose.data) return null;
  const row = pose.data as SavedPoseRow;
  const [likes, liked, uses] = await Promise.all([
    sb.from("composition_likes").select("user_id", { head: true, count: "exact" }).eq("saved_pose_id", id),
    viewer ? sb.from("composition_likes").select("user_id", { head: true, count: "exact" }).eq("saved_pose_id", id).eq("user_id", viewer) : null,
    sb.from("composition_uses").select("id", { head: true, count: "exact" }).eq("composition_key", `saved:${id}`).gt("created_at", since),
  ]);
  const [item] = await withAuthors([await toPoseItem(row, { likes: likes.count ?? 0, liked: !!liked?.count, uses: uses.count ?? 0, mine: viewer === row.owner })], [row.owner]);
  return { ...(item as Extract<FeedItem, { kind: "pose" }>), description: row.description?.trim() || null };
}

export const CREATOR_PAGE = 24;

export function creatorWorksCursor(raw: string | null) {
  const [time = "", id, ...extra] = (raw ?? "").split("|");
  const at = cursorTime(time);
  if (!at || extra.length || (id !== undefined && !UUID.test(id))) return { at: null, id: null };
  return { at, id: id ?? null };
}

type WorkRow = SavedPoseRow & { kind: "pose" | "result"; result_path: string | null; uses_7d: number; likes: number };

/**
 * One page of a creator's public works for /creators/{id}, newest first (creator_works_page_v2, 0014).
 * Returns profile cards only (toCreatorWork): no owner, prompt or character fields.
 * null when the lookup failed, so the page can say so instead of showing an empty profile.
 */
export async function creatorWorksPage(owner: string, before: ReturnType<typeof creatorWorksCursor>): Promise<{ items: CreatorWork[]; next: string | null } | null> {
  const { data, error } = await serverSupabase().rpc("creator_works_page_v2", {
    p_owner: owner, p_limit: CREATOR_PAGE + 1, p_before_at: before.at, p_before_id: before.id,
  });
  if (error) { logFailure("creators works", error); return null; }
  const fetched = (data ?? []) as WorkRow[];
  const rows = fetched.slice(0, CREATOR_PAGE);
  const titles = await publicTitles(rows.filter((row) => row.kind === "result").map((row) => row.id));
  const items = await Promise.all(rows.map(async (row) => {
    const counts = { uses: Number(row.uses_7d), likes: Number(row.likes), liked: false, mine: false };
    const item = row.kind === "result"
      ? await toResultItem({ id: row.id, owner: row.owner, pose: row.data, result_path: row.result_path, visibility: row.visibility, created_at: row.created_at, title: titles.get(row.id) }, counts)
      : await toPoseItem(row, counts);
    return toCreatorWork(item);
  }));
  const last = rows.at(-1);
  return { items, next: last && fetched.length > CREATOR_PAGE ? `${last.created_at}|${last.id}` : null };
}
