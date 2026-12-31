import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/supabase/session";
import { serverSupabase } from "@/lib/supabase/server";
import { resultImages, type ResultImage } from "@/lib/server/result-images";
import { FRIENDLY } from "@/lib/ui/friendly-error";
import { sharedCharacters } from "@/lib/server/character-access";
import { logFailure } from "@/lib/server/log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PAGE = 30;

export type UsageItem =
  | {
      type: "generation";
      id: string;
      createdAt: string;
      kind: "pose" | "concept";
      status: "queued" | "processing" | "done" | "failed";
      /** Raw provider error; the client turns it into user-facing copy. */
      error: string | null;
      retry: boolean;
      characters: string[];
      style: string | null;
      aspect: string | null;
      /** Small list picture; null until the browser has made one from resultUrl. */
      thumbUrl: string | null;
      resultUrl: string | null;
      /** Net credits for this job from the ledger (charge plus refund); 0 in the beta. */
      credits: number;
    }
  | { type: "photo"; id: string; createdAt: string };

/**
 * The signed-in user's usage, newest first: image generations (with their
 * characters, retry flag, result thumbnail and net credits) and photo
 * analyses, which only record when they happened. Reads existing tables only.
 * `?before=<ISO time>` pages further back across both sources.
 */
export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const before = req.nextUrl.searchParams.get("before");
  if (before && Number.isNaN(Date.parse(before))) return NextResponse.json({ error: "invalid cursor" }, { status: 400 });
  try {
    const sb = serverSupabase();
    let generations = sb.from("generations")
      .select("id,kind,status,error_message,character_id,result_path,created_at,style:pose->>style,aspect:pose->>aspect")
      .eq("owner", user.id).order("created_at", { ascending: false }).limit(PAGE + 1);
    let photos = sb.from("reference_pose_policy_events")
      .select("id,created_at")
      .eq("owner", user.id).order("created_at", { ascending: false }).limit(PAGE + 1);
    if (before) { generations = generations.lt("created_at", before); photos = photos.lt("created_at", before); }
    const [gens, analyses] = await Promise.all([generations, photos]);
    if (gens.error) throw gens.error;
    if (analyses.error) throw analyses.error;

    // Each source is cut at the same cursor, so the newest PAGE of their
    // union is exactly the newest PAGE overall.
    const merged = [
      ...(gens.data ?? []).map((row) => ({ at: row.created_at as string, gen: row })),
      ...(analyses.data ?? []).map((row) => ({ at: row.created_at as string, photo: row })),
    ].sort((a, b) => b.at.localeCompare(a.at));
    const page = merged.slice(0, PAGE);
    const genRows = page.flatMap((item) => "gen" in item && item.gen ? [item.gen] : []);
    const ids = genRows.map((row) => row.id as string);

    const [links, events, ledger] = ids.length ? await Promise.all([
      sb.from("generation_characters").select("generation_id,character_id,sort").eq("owner", user.id).in("generation_id", ids),
      sb.from("generation_policy_events").select("generation_id,event_kind").eq("owner", user.id).in("generation_id", ids),
      sb.from("credit_ledger").select("ref,delta").eq("user_id", user.id).in("ref", ids),
    ]) : [{ data: [], error: null }, { data: [], error: null }, { data: [], error: null }];
    for (const result of [links, events, ledger]) if (result.error) throw result.error;

    const characterIds = new Set<string>([...genRows.map((row) => row.character_id as string), ...(links.data ?? []).map((row) => row.character_id as string)]);
    const names = new Map<string, string>();
    if (characterIds.size) {
      const chars = await sb.from("characters").select("id,name,deleted_at").eq("owner", user.id).in("id", [...characterIds]);
      if (chars.error) throw chars.error;
      for (const c of chars.data ?? []) names.set(c.id, c.deleted_at ? "(삭제됨)" : c.name);
      for (const c of await sharedCharacters(sb, user.id, [...characterIds].filter((id) => !names.has(id)))) names.set(c.id, c.name);
    }
    const castOf = new Map<string, string[]>();
    for (const link of [...(links.data ?? [])].sort((a, b) => a.sort - b.sort)) {
      castOf.set(link.generation_id, [...(castOf.get(link.generation_id) ?? []), names.get(link.character_id) ?? "(삭제됨)"]);
    }
    const retries = new Set((events.data ?? []).filter((row) => row.event_kind === "quality_retry").map((row) => row.generation_id as string));
    const credits = new Map<string, number>();
    for (const row of ledger.data ?? []) credits.set(row.ref as string, (credits.get(row.ref as string) ?? 0) + (row.delta as number));

    const images = await resultImages(genRows.map((row) => ({
      id: row.id as string, owner: user.id, status: row.status as string, result_path: row.result_path as string | null,
    }))).catch(() => new Map<string, ResultImage>());
    const items: UsageItem[] = page.map((item): UsageItem => {
      if ("photo" in item && item.photo) return { type: "photo", id: String(item.photo.id), createdAt: item.at };
      const row = (item as { gen: Record<string, unknown> }).gen;
      const id = row.id as string;
      return {
        type: "generation",
        id,
        createdAt: item.at,
        kind: row.kind === "concept" ? "concept" : "pose",
        status: row.status as "queued" | "processing" | "done" | "failed",
        error: (row.error_message as string | null) ?? null,
        retry: retries.has(id),
        characters: castOf.get(id) ?? [names.get(row.character_id as string) ?? "(삭제됨)"],
        style: (row.style as string | null) ?? null,
        aspect: (row.aspect as string | null) ?? null,
        thumbUrl: images.get(id)?.thumb ?? null,
        resultUrl: images.get(id)?.url ?? null,
        credits: credits.get(id) ?? 0,
      };
    });
    return NextResponse.json(
      { items, nextBefore: merged.length > PAGE ? page[page.length - 1].at : null },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    logFailure("usage/history", error);
    return NextResponse.json({ error: FRIENDLY.historyLoad }, { status: 500 });
  }
}
