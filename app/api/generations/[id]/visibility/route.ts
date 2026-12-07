import { NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/supabase/session";
import { serverSupabase } from "@/lib/supabase/server";
import { UUID } from "@/lib/server/feed";
import { VISIBILITIES } from "@/lib/pose/saved-scenes";
import { FRIENDLY } from "@/lib/ui/friendly-error";
import { logFailure } from "@/lib/server/log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Sets who can see one of my finished results (내 작품): 나만 보기 / 구도만 공개 /
 * 결과 그림과 함께 공개. Only "결과 그림과 함께 공개" shows the extra instruction.
 */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await params;
  const parsed = z.object({ visibility: z.enum(VISIBILITIES) }).strict().safeParse(await req.json().catch(() => null));
  if (!UUID.test(id) || !parsed.success) return NextResponse.json({ error: FRIENDLY.badRequest }, { status: 400 });
  const { data, error } = await serverSupabase().from("generations").update({ visibility: parsed.data.visibility })
    .eq("id", id).eq("owner", user.id).eq("status", "done").select("id,visibility").maybeSingle();
  if (error) {
    if (!/RESULT_NOT_READY/.test(error.message)) logFailure("generations visibility", error);
    return NextResponse.json({ error: FRIENDLY.visibilityFailed }, { status: /RESULT_NOT_READY/.test(error.message) ? 409 : 500 });
  }
  if (!data) return NextResponse.json({ error: "not found" }, { status: 404 });
  return NextResponse.json({ id: data.id, visibility: data.visibility });
}
