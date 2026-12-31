import { NextRequest, NextResponse } from "next/server";
import { serverSupabase } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session";
import { resultImages } from "@/lib/server/result-images";
import { FRIENDLY } from "@/lib/ui/friendly-error";
import { sharedCharacters } from "@/lib/server/character-access";
import { logFailure } from "@/lib/server/log";
import { isMissingGenreColumn } from "@/lib/server/work-genre";
import { isMissingTitleColumn } from "@/lib/generation/title";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const GALLERY_PAGE = 24;
const MAX_PAGE = 60;
const COLUMNS = "id,owner,character_id,provider,model,created_at,result_path,visibility,extra_prompt";

type GenerationRow = {
  id: string; owner: string; character_id: string; provider: string; model: string; created_at: string;
  result_path: string | null; visibility: string; extra_prompt: string | null; title?: string | null; genre?: string | null;
};

/**
 * 본인의 완료된 장면(kind=pose), 최신순 한 페이지. 캐릭터 그림(kind=concept)은 작품이 아니라 캐릭터에서만 보인다. `?before=<created_at>`로 다음 페이지.
 * 목록은 `thumb_url`(없으면 null — 브라우저가 만들어 올린다), 크게 보기는 `result_url`.
 * `title`은 본인에게만. 0018 적용 전 DB에서는 응답에서 빠지고, 화면은 제목 입력을 숨긴다. `genre`(0034)도 같다.
 */
export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user)
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    const before = req.nextUrl.searchParams.get("before");
    if (before && Number.isNaN(Date.parse(before)))
      return NextResponse.json({ error: FRIENDLY.badRequest }, { status: 400 });
    const requested = Number(req.nextUrl.searchParams.get("limit") ?? GALLERY_PAGE);
    const limit = Number.isInteger(requested) && requested > 0 ? Math.min(requested, MAX_PAGE) : GALLERY_PAGE;

    const sb = serverSupabase();
    const page = (columns: string) => {
      let query = sb
        .from("generations")
        .select(columns)
        .eq("owner", user.id)
        .eq("status", "done")
        .eq("kind", "pose")
        .order("created_at", { ascending: false })
        .limit(limit + 1);
      if (before) query = query.lt("created_at", before);
      return query as unknown as PromiseLike<{ data: GenerationRow[] | null; error: { code?: string; message: string } | null }>;
    };
    let gens = await page(`${COLUMNS},title,genre`);
    if (isMissingGenreColumn(gens.error)) gens = await page(`${COLUMNS},title`);
    if (isMissingTitleColumn(gens.error)) gens = await page(COLUMNS);
    if (gens.error) throw gens.error;
    const rows = (gens.data ?? []).slice(0, limit);

    const charIds = Array.from(new Set(rows.map((g) => g.character_id)));
    const names = new Map<string, string>();
    const [chars, images] = await Promise.all([
      charIds.length
        ? sb.from("characters").select("id,name,deleted_at").in("id", charIds).eq("owner", user.id)
        : Promise.resolve({ data: [], error: null }),
      resultImages(rows),
    ]);
    if (chars.error) throw chars.error;
    for (const c of chars.data ?? []) names.set(c.id, c.deleted_at ? "(삭제됨)" : c.name);
    for (const c of await sharedCharacters(sb, user.id, charIds.filter((id) => !names.has(id)))) names.set(c.id, c.name);

    const items = rows.map((g) => ({
      id: g.id,
      character_id: g.character_id,
      provider: g.provider,
      model: g.model,
      created_at: g.created_at,
      visibility: g.visibility,
      extra_prompt: g.extra_prompt,
      title: g.title,
      genre: g.genre,
      result_url: images.get(g.id)?.url ?? null,
      thumb_url: images.get(g.id)?.thumb ?? null,
      character_name: names.get(g.character_id) ?? "(삭제됨)",
    }));
    const nextBefore = (gens.data ?? []).length > limit ? rows[rows.length - 1].created_at : null;

    return NextResponse.json({ items, nextBefore });
  } catch (e) {
    logFailure("generations list", e);
    return NextResponse.json(
      { error: FRIENDLY.internal },
      { status: 500 },
    );
  }
}
