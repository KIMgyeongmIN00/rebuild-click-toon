import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/supabase/session";
import { serverSupabase } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DEDUPE_MINUTES = 10;
const keySchema = z.string().regex(/^(preset|duo|saved):[A-Za-z0-9_-]{1,64}$/);

/**
 * Records one "이 구도로 만들기" (H4/H5). Visitors count too, by a daily
 * hash of address and browser; the same person and composition count once
 * per 10 minutes. Always answers 204 so the workroom never waits on it.
 */
export async function POST(req: NextRequest) {
  const parsed = z.object({ key: keySchema }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return new NextResponse(null, { status: 400 });
  const key = parsed.data.key;
  const user = await getSessionUser();
  const ip = req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "";
  const visitor = user ? null : createHash("sha256").update(`${new Date().toISOString().slice(0, 10)}|${ip}|${req.headers.get("user-agent") ?? ""}`).digest("hex").slice(0, 32);
  const sb = serverSupabase();
  const since = new Date(Date.now() - DEDUPE_MINUTES * 60_000).toISOString();
  const recent = sb.from("composition_uses").select("id", { head: true, count: "exact" }).eq("composition_key", key).gt("created_at", since);
  const { count } = await (user ? recent.eq("user_id", user.id) : recent.eq("visitor_hash", visitor!));
  if (!count) {
    const { error } = await sb.from("composition_uses").insert({ composition_key: key, user_id: user?.id ?? null, visitor_hash: visitor });
    if (error) console.error("[compositions/use]", error.message);
  }
  return new NextResponse(null, { status: 204 });
}
