import { NextRequest, NextResponse } from "next/server";
import { serverSupabase } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session";
import { hasRequiredAgreements } from "@/lib/legal/agreements";
import { UUID } from "@/lib/server/feed";
import { FRIENDLY } from "@/lib/ui/friendly-error";
import { logFailure } from "@/lib/server/log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const answer = (run: (userId: string, characterId: string) => Promise<NextResponse>, agreements: boolean) =>
  async (_req: NextRequest, ctx: { params: Promise<{ id: string }> }) => {
    try {
      const user = await getSessionUser();
      if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
      if (agreements && !hasRequiredAgreements(user.user_metadata)) return NextResponse.json({ error: FRIENDLY.agreementsRequired, code: "AGREEMENTS_REQUIRED" }, { status: 403 });
      const { id } = await ctx.params;
      return UUID.test(id) ? await run(user.id, id) : NextResponse.json({ error: FRIENDLY.characterClosed }, { status: 404 });
    } catch (error) {
      logFailure("characters/:id save", error);
      return NextResponse.json({ error: FRIENDLY.internal }, { status: 500 });
    }
  };

/** Adds another member's shared character to mine. 404 when it is not shared (any more) or is my own. */
export const POST = answer(async (userId, characterId) => {
  const { data, error } = await serverSupabase().rpc("save_shared_character", { p_character_id: characterId, p_user: userId });
  if (error) throw error;
  return data ? NextResponse.json({ saved: true }) : NextResponse.json({ error: FRIENDLY.characterClosed }, { status: 404 });
}, true);

/** Takes it out again. Works already made with it stay. */
export const DELETE = answer(async (userId, characterId) => {
  const { error } = await serverSupabase().rpc("unsave_character", { p_character_id: characterId, p_user: userId });
  if (error) throw error;
  return NextResponse.json({ saved: false });
}, false);
