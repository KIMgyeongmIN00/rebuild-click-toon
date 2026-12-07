import { NextRequest, NextResponse } from "next/server";
import { serverSupabase } from "@/lib/supabase/server";
import { logFailure } from "@/lib/server/log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const KEY = /^(preset|duo|saved|result):[A-Za-z0-9_-]{1,64}$/;

/** 7-day "이 구도로 만들기" counts for up to 50 compositions, for the home cards (H5). */
export async function GET(req: NextRequest) {
  const keys = [...new Set((req.nextUrl.searchParams.get("keys") ?? "").split(",").filter((key) => KEY.test(key)))].slice(0, 50);
  const counts: Record<string, number> = Object.fromEntries(keys.map((key) => [key, 0]));
  if (!keys.length) return NextResponse.json({ counts });
  const since = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const { data, error } = await serverSupabase().from("composition_uses").select("composition_key").in("composition_key", keys).gt("created_at", since).limit(20_000);
  if (error) logFailure("compositions/counts", error);
  for (const row of data ?? []) counts[row.composition_key] = (counts[row.composition_key] ?? 0) + 1;
  return NextResponse.json({ counts }, { headers: { "Cache-Control": "public, max-age=60" } });
}
