import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/supabase/session";
import { serverSupabase } from "@/lib/supabase/server";
import { FRIENDLY } from "@/lib/ui/friendly-error";
import { logFailure } from "@/lib/server/log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PAGE = 30;

/**
 * The signed-in user's credit ledger, newest first: every top-up, charge,
 * refund and adjustment. `?before=<ISO time>` pages further back.
 */
export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const before = req.nextUrl.searchParams.get("before");
  if (before && Number.isNaN(Date.parse(before))) return NextResponse.json({ error: "invalid cursor" }, { status: 400 });
  let query = serverSupabase()
    .from("credit_ledger")
    .select("id,delta,reason,bucket,ref,created_at")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(PAGE + 1);
  if (before) query = query.lt("created_at", before);
  const { data, error } = await query;
  if (error) {
    logFailure("wallet/ledger", error);
    return NextResponse.json({ error: FRIENDLY.historyLoad }, { status: 500 });
  }
  const rows = data ?? [];
  const items = rows.slice(0, PAGE);
  return NextResponse.json(
    { items, nextBefore: rows.length > PAGE ? items[items.length - 1].created_at : null },
    { headers: { "Cache-Control": "no-store" } },
  );
}
