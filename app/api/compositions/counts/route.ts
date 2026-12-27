import { NextRequest, NextResponse } from "next/server";
import { compositionCounts } from "@/lib/server/composition-counts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const KEY = /^(preset|duo|saved|result):[A-Za-z0-9_-]{1,64}$/;

/** 7-day "이 구도로 만들기" counts for up to 50 compositions, for the home cards (H5). */
export async function GET(req: NextRequest) {
  const keys = [...new Set((req.nextUrl.searchParams.get("keys") ?? "").split(",").filter((key) => KEY.test(key)))].slice(0, 50);
  if (!keys.length) return NextResponse.json({ counts: {} });
  return NextResponse.json({ counts: await compositionCounts(keys) }, { headers: { "Cache-Control": "public, max-age=60" } });
}
