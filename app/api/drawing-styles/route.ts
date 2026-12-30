import { NextRequest, NextResponse } from "next/server";
import { serverSupabase } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session";
import { hasRequiredAgreements } from "@/lib/legal/agreements";
import { DRAWING_STYLE_IMAGES } from "@/lib/drawing-styles";
import { dropStyleFiles, storeStyleFiles, STYLE_FIELDS, styleFiles, styleItems, styleName, type StyleRow } from "@/lib/server/drawing-styles";
import { isMissingFeedbackSchema as isMissingSchema } from "@/lib/server/result-feedback";
import { FRIENDLY } from "@/lib/ui/friendly-error";
import { logFailure } from "@/lib/server/log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store" };

/** 내 그림체, oldest first. */
export async function GET() {
  try {
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    const { data, error } = await serverSupabase().from("drawing_styles").select(STYLE_FIELDS).eq("owner", user.id).order("created_at");
    if (isMissingSchema(error)) return NextResponse.json({ available: false, items: [] }, { headers: NO_STORE });
    if (error) throw error;
    return NextResponse.json({ available: true, items: await styleItems(data as StyleRow[]) }, { headers: NO_STORE });
  } catch (error) {
    logFailure("drawing-styles", error);
    return NextResponse.json({ error: FRIENDLY.internal }, { status: 500 });
  }
}

/** FormData: name, file (1–3), rights="true" (every picture is the member's to use). */
export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    if (!hasRequiredAgreements(user.user_metadata)) return NextResponse.json({ error: FRIENDLY.agreementsRequired, code: "AGREEMENTS_REQUIRED" }, { status: 403 });
    const form = await req.formData();
    const name = styleName(form.get("name"));
    const files = styleFiles(form);
    if (typeof files === "string") return NextResponse.json({ error: files }, { status: 400 });
    if (!name || !files.length || files.length > DRAWING_STYLE_IMAGES || form.get("rights") !== "true")
      return NextResponse.json({ error: FRIENDLY.badRequest }, { status: 400 });

    const paths = await storeStyleFiles(files);
    const made = await serverSupabase().rpc("create_drawing_style", { p_owner: user.id, p_name: name, p_paths: paths });
    if (made.error) {
      const limit = /DRAWING_STYLE_LIMIT/.test(made.error.message ?? "");
      // Only a clear refusal proves that no style points to these files.
      if (limit || isMissingSchema(made.error)) await dropStyleFiles(paths);
      if (limit) return NextResponse.json({ error: FRIENDLY.drawingStyleLimit, code: "DRAWING_STYLE_LIMIT" }, { status: 409 });
      if (isMissingSchema(made.error)) return NextResponse.json({ error: FRIENDLY.unavailable }, { status: 503 });
      throw made.error;
    }
    const [item] = await styleItems([made.data as StyleRow]);
    return NextResponse.json({ item }, { status: 201 });
  } catch (error) {
    logFailure("drawing-styles", error);
    return NextResponse.json({ error: FRIENDLY.internal }, { status: 500 });
  }
}
