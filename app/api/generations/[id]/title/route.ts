import { NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/supabase/session";
import { serverSupabase } from "@/lib/supabase/server";
import { UUID } from "@/lib/server/feed";
import { isMissingTitleColumn, resultTitleSchema } from "@/lib/generation/title";
import { FRIENDLY } from "@/lib/ui/friendly-error";
import { logFailure } from "@/lib/server/log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({ title: resultTitleSchema.nullable() }).strict();

/** Sets or clears (empty or null) the title of one of my finished results. */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    const { id } = await params;
    if (!UUID.test(id)) return NextResponse.json({ error: FRIENDLY.badRequest }, { status: 400 });
    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: FRIENDLY.titleInvalid }, { status: 400 });
    const { data, error } = await serverSupabase().from("generations").update({ title: parsed.data.title })
      .eq("id", id).eq("owner", user.id).eq("status", "done").eq("kind", "pose").select("id,title").maybeSingle();
    if (error) {
      logFailure("generations title", error, { generationId: id });
      return NextResponse.json({ error: FRIENDLY.titleSave }, { status: isMissingTitleColumn(error) ? 503 : 500 });
    }
    if (!data) return NextResponse.json({ error: "not found" }, { status: 404 });
    return NextResponse.json({ id: data.id, title: data.title });
  } catch (error) {
    logFailure("generations title", error);
    return NextResponse.json({ error: FRIENDLY.titleSave }, { status: 500 });
  }
}
