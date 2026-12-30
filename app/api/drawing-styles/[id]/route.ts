import { NextRequest, NextResponse } from "next/server";
import { serverSupabase } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session";
import { hasRequiredAgreements } from "@/lib/legal/agreements";
import { UUID } from "@/lib/server/feed";
import { DRAWING_STYLE_IMAGES } from "@/lib/drawing-styles";
import { dropStyleFiles, imageKey, storeStyleFiles, STYLE_FIELDS, styleFiles, styleItems, styleName, type StyleRow } from "@/lib/server/drawing-styles";
import { isMissingFeedbackSchema as isMissingSchema } from "@/lib/server/result-feedback";
import { FRIENDLY } from "@/lib/ui/friendly-error";
import { logFailure } from "@/lib/server/log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const missing = () => NextResponse.json({ error: FRIENDLY.drawingStyleNotFound }, { status: 404 });

/** FormData: name, keep (keys of the pictures that stay), file (new ones; they need rights="true"). */
export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    if (!hasRequiredAgreements(user.user_metadata)) return NextResponse.json({ error: FRIENDLY.agreementsRequired, code: "AGREEMENTS_REQUIRED" }, { status: 403 });
    const { id } = await ctx.params;
    if (!UUID.test(id)) return missing();
    const sb = serverSupabase();
    const found = await sb.from("drawing_styles").select(STYLE_FIELDS).eq("id", id).eq("owner", user.id).maybeSingle();
    if (found.error && !isMissingSchema(found.error)) throw found.error;
    if (!found.data) return missing();
    const before = found.data as StyleRow;

    const form = await req.formData();
    const name = styleName(form.get("name"));
    const files = styleFiles(form);
    if (typeof files === "string") return NextResponse.json({ error: files }, { status: 400 });
    const keep = new Set(form.getAll("keep").map(String));
    const kept = before.paths.filter((path) => keep.has(imageKey(path)));
    const count = kept.length + files.length;
    if (!name || !count || count > DRAWING_STYLE_IMAGES || (files.length && form.get("rights") !== "true"))
      return NextResponse.json({ error: FRIENDLY.badRequest }, { status: 400 });

    const added = await storeStyleFiles(files);
    // `paths` as read: a change made in another tab meanwhile is not overwritten.
    const saved = await sb.from("drawing_styles")
      .update({ name, paths: [...kept, ...added], ...(files.length ? { rights_confirmed_at: new Date().toISOString() } : {}) })
      .eq("id", id).eq("owner", user.id).eq("paths", `{${before.paths.map((path) => `"${path}"`).join(",")}}`)
      .select(STYLE_FIELDS).maybeSingle();
    if (saved.error) throw saved.error;
    if (!saved.data) { await dropStyleFiles(added); return missing(); }
    const [item] = await styleItems([saved.data as StyleRow]);
    return NextResponse.json({ item });
  } catch (error) {
    logFailure("drawing-styles/:id", error);
    return NextResponse.json({ error: FRIENDLY.internal }, { status: 500 });
  }
}

/** Finished pictures stay; the style's own pictures are removed by the file cleanup (0036's trigger). */
export async function DELETE(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    const { id } = await ctx.params;
    if (!UUID.test(id)) return missing();
    const { data, error } = await serverSupabase().from("drawing_styles").delete().eq("id", id).eq("owner", user.id).select("id");
    if (error && !isMissingSchema(error)) throw error;
    return data?.length ? NextResponse.json({ ok: true }) : missing();
  } catch (error) {
    logFailure("drawing-styles/:id", error);
    return NextResponse.json({ error: FRIENDLY.internal }, { status: 500 });
  }
}
