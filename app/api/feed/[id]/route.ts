import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/supabase/session";
import { feedDetail } from "@/lib/server/feed";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** One public result or saved pose for the detail window and /feed/{id}. Private or deleted → 404. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getSessionUser();
  const item = await feedDetail(id, user?.id ?? null);
  if (!item) return NextResponse.json({ error: "볼 수 없는 그림이에요." }, { status: 404, headers: { "Cache-Control": "no-store" } });
  return NextResponse.json({ item }, { headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
}
