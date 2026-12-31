import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { serverSupabase } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session";
import { hasRequiredAgreements } from "@/lib/legal/agreements";
import { UUID } from "@/lib/server/feed";
import { FRIENDLY } from "@/lib/ui/friendly-error";
import { logFailure } from "@/lib/server/log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** `rights`: the maker confirmed that they may let others use it. The database keeps when. */
const bodySchema = z.union([z.object({ shared: z.literal(true), rights: z.literal(true) }), z.object({ shared: z.literal(false) })]);

/** The maker starts or stops sharing a character with other members. */
export async function PUT(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    if (!hasRequiredAgreements(user.user_metadata)) return NextResponse.json({ error: FRIENDLY.agreementsRequired, code: "AGREEMENTS_REQUIRED" }, { status: 403 });
    const { id } = await ctx.params;
    const body = bodySchema.safeParse(await req.json().catch(() => null));
    if (!body.success) return NextResponse.json({ error: FRIENDLY.badRequest }, { status: 400 });
    const missing = () => NextResponse.json({ error: FRIENDLY.characterNotFound }, { status: 404 });
    if (!UUID.test(id)) return missing();
    const visibility = body.data.shared ? "shared" : "private";
    const { data, error } = await serverSupabase().rpc("set_character_visibility", { p_character_id: id, p_owner: user.id, p_visibility: visibility });
    if (error?.message?.includes("CHARACTER_NOT_READY")) return NextResponse.json({ error: FRIENDLY.characterDrawing, code: "CHARACTER_NOT_READY" }, { status: 409 });
    if (error) throw error;
    return data ? NextResponse.json({ visibility }) : missing();
  } catch (error) {
    logFailure("characters/:id sharing", error);
    return NextResponse.json({ error: FRIENDLY.internal }, { status: 500 });
  }
}
