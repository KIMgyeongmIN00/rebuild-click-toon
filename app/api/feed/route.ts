import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/supabase/session";
import { serverSupabase } from "@/lib/supabase/server";
import { toPoseItem, toResultItem, withAuthors } from "@/lib/server/feed";
import type { SavedPoseRow } from "@/lib/server/saved-poses";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SORTS = ["popular", "rising", "latest"] as const;
const PAGE = 24;

type Row = SavedPoseRow & { kind: "pose" | "result"; result_path: string | null; uses_7d: number; likes: number };

/**
 * The home feed (H5): public results and public saved poses in one ranking
 * (인기 / 급상승 / 최신), with like counts and whether I liked each.
 */
export async function GET(req: NextRequest) {
  const rawSort = req.nextUrl.searchParams.get("sort");
  const sort = (SORTS as readonly string[]).includes(rawSort ?? "") ? rawSort! : "popular";
  const before = req.nextUrl.searchParams.get("before");
  const beforeAt = before && !Number.isNaN(Date.parse(before)) ? before : null;
  const sb = serverSupabase();
  const { data, error } = await sb.rpc("feed_items", { p_sort: sort, p_limit: PAGE, p_before: beforeAt });
  if (error) {
    console.error("[feed]", error.message);
    return NextResponse.json({ items: [], next: null });
  }
  const rows = data as Row[];
  const user = await getSessionUser();
  const liked = new Set<string>();
  if (user && rows.length) {
    const poseIds = rows.filter((row) => row.kind === "pose").map((row) => row.id);
    const resultIds = rows.filter((row) => row.kind === "result").map((row) => row.id);
    const [poses, results] = await Promise.all([
      poseIds.length ? sb.from("composition_likes").select("saved_pose_id").eq("user_id", user.id).in("saved_pose_id", poseIds) : null,
      resultIds.length ? sb.from("generation_likes").select("generation_id").eq("user_id", user.id).in("generation_id", resultIds) : null,
    ]);
    for (const row of poses?.data ?? []) liked.add(row.saved_pose_id);
    for (const row of results?.data ?? []) liked.add(row.generation_id);
  }
  const plain = await Promise.all(rows.map((row) => {
    const counts = { uses: Number(row.uses_7d), likes: Number(row.likes), liked: liked.has(row.id), mine: user?.id === row.owner };
    return row.kind === "result"
      ? toResultItem({ id: row.id, owner: row.owner, pose: row.data, result_path: row.result_path, visibility: row.visibility, created_at: row.created_at }, counts)
      : toPoseItem(row, counts);
  }));
  // Nickname and picture of each author (QA-10); owner ids stay here.
  const items = await withAuthors(plain, rows.map((row) => row.owner));
  // Only "latest" pages by time; the ranked sorts show one page.
  const next = sort === "latest" && rows.length === PAGE ? rows[rows.length - 1].created_at : null;
  return NextResponse.json({ sort, items, next }, { headers: { "Cache-Control": "no-store" } });
}
