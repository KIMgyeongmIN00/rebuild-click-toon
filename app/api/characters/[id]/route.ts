import { NextRequest, NextResponse } from "next/server";
import {
  REF_BUCKET,
  serverSupabase,
} from "@/lib/supabase/server";
import { imageUrl, imageUrls } from "@/lib/storage/images";
import { openCharacter } from "@/lib/server/shared-characters";
import { conceptFileName, settleDrafts } from "@/lib/server/character-drafts";
import { conceptJobOf, isPendingRef } from "@/lib/characters/concept-job";
import { resultImages } from "@/lib/server/result-images";
import { getSessionUser } from "@/lib/supabase/session";
import { characterMetaSchema } from "@/types/character";
import { FRIENDLY } from "@/lib/ui/friendly-error";
import { logFailure } from "@/lib/server/log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 이 캐릭터가 "등장한" 내 생성물 전부. generations.character_id는 대표 캐릭터일 뿐이므로 조인 테이블을 경유해야 조연으로 참여한 장면도 나온다. */
async function myPictures(sb: ReturnType<typeof serverSupabase>, owner: string, characterId: string) {
  const links = await sb.from("generation_characters").select("generation_id").eq("character_id", characterId).eq("owner", owner);
  if (links.error) throw links.error;
  const ids = (links.data ?? []).map((link) => link.generation_id as string);
  if (!ids.length) return [];
  const found = await sb.from("generations").select("*").in("id", ids).eq("owner", owner).order("created_at", { ascending: false });
  if (found.error) throw found.error;
  const images = await resultImages(found.data ?? []);
  return (found.data ?? []).map((g) => ({ ...g, result_url: images.get(g.id)?.url ?? null, thumb_url: images.get(g.id)?.thumb ?? null }));
}

export async function GET(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  try {
    const user = await getSessionUser();
    if (!user)
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    const { id } = await ctx.params;
    const sb = serverSupabase();
    const charRes = await sb
      .from("characters")
      .select("*")
      .eq("id", id)
      .eq("owner", user.id)
      .is("deleted_at", null)
      .maybeSingle();
    if (charRes.error) throw charRes.error;
    if (!charRes.data) {
      // Another member's: open while its maker shares it. The works are still only mine.
      const open = await openCharacter(sb, user.id, id);
      if (!open) return NextResponse.json({ error: "not found" }, { status: 404 });
      return NextResponse.json({ character: open, generations: (await myPictures(sb, user.id, id)).filter((g) => g.kind !== "concept"), drawings: [] });
    }

    const [row] = await settleDrafts(sb, user.id, [charRes.data]);
    if (!row) return NextResponse.json({ error: "not found" }, { status: 404 });
    const pending = isPendingRef(row.ref_path);

    // The newest side and back pictures, when the character has them.
    const assets = await sb.from("character_assets").select("kind,path").eq("character_id", id).eq("owner", user.id)
      .in("kind", ["side", "back"]).order("created_at", { ascending: false });
    if (assets.error) throw assets.error;
    const viewPath = (kind: string) => assets.data?.find((asset) => asset.kind === kind)?.path as string | undefined;
    const viewUrls = await imageUrls(REF_BUCKET, [viewPath("side"), viewPath("back")]);
    const character = {
      ...row,
      pending,
      ref_url: pending ? null : await imageUrl(REF_BUCKET, row.ref_path),
      thumb_url: row.thumb_path
        ? await imageUrl(REF_BUCKET, row.thumb_path)
        : null,
      side_url: viewUrls.get(viewPath("side") ?? "") ?? null,
      back_url: viewUrls.get(viewPath("back") ?? "") ?? null,
    };

    const all = await myPictures(sb, user.id, id);
    const generations = all.filter((g) => g.kind !== "concept");
    // Pictures of the character itself are not works. Listed apart, and only the ones the character does not already show.
    const drawings = all.filter((g) => g.kind === "concept" && g.status === "done" && conceptJobOf(g.pose)?.mode !== "views"
      && !row.ref_path.includes(`/${conceptFileName(g.id)}`));

    return NextResponse.json({ character, generations, drawings });
  } catch (e) {
    logFailure("characters/:id GET", e);
    return NextResponse.json(
      { error: FRIENDLY.internal },
      { status: 500 },
    );
  }
}

export async function PATCH(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  try {
    const user = await getSessionUser();
    if (!user)
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    const { id } = await ctx.params;
    const body = (await req.json()) as { name?: string; meta?: unknown };
    const update: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (typeof body.name === "string" && body.name.trim())
      update.name = body.name.trim();
    if (body.meta !== undefined) {
      const meta = characterMetaSchema.safeParse(body.meta);
      if (!meta.success) return NextResponse.json({ error: FRIENDLY.characterMeta }, { status: 400 });
      update.meta = meta.data;
    }

    const sb = serverSupabase();
    const { data, error } = await sb
      .from("characters")
      .update(update)
      .eq("id", id)
      .eq("owner", user.id)
      .is("deleted_at", null)
      .select("id");
    if (error) throw error;
    if (!data || data.length === 0)
      return NextResponse.json({ error: "not found" }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (e) {
    logFailure("characters/:id PATCH", e);
    return NextResponse.json(
      { error: FRIENDLY.internal },
      { status: 500 },
    );
  }
}

export async function DELETE(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  try {
    const user = await getSessionUser();
    if (!user)
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    const { id } = await ctx.params;
    const sb = serverSupabase();
    const { data: deleted, error } = await sb.rpc("soft_delete_character", {
      p_character_id: id,
      p_owner: user.id,
    });
    if (error) throw error;
    if (!deleted)
      return NextResponse.json({ error: "not found" }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (e) {
    logFailure("characters/:id DELETE", e);
    return NextResponse.json(
      { error: FRIENDLY.internal },
      { status: 500 },
    );
  }
}
