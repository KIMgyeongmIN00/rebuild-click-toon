import { NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/supabase/session";
import { serverSupabase } from "@/lib/supabase/server";
import { FRIENDLY } from "@/lib/ui/friendly-error";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Delete the account and record its object cleanup atomically. QStash removes files afterward. */
export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const parsed = z.object({ confirm: z.literal("탈퇴"), acceptLoss: z.boolean().optional() }).strict().safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: FRIENDLY.accountConfirm }, { status: 400 });

  const { data, error } = await serverSupabase().rpc("delete_account_v2", {
    p_owner: user.id,
    p_accept_loss: parsed.data.acceptLoss === true,
  });
  if (data === "active_pass" && !error) {
    return NextResponse.json({ error: FRIENDLY.accountActivePass, code: "ACTIVE_PASS" }, { status: 409 });
  }
  // A concurrent request for the authenticated user may already have deleted the account.
  if (error || (data !== "deleted" && data !== "missing")) {
    console.error("[account/delete] database operation failed", error?.code);
    return NextResponse.json({ error: FRIENDLY.accountDelete }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
