import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The visitor's country from Cloudflare, for the cookie banner. Nothing is stored. */
export async function GET(req: Request) {
  const country = req.headers.get("cf-ipcountry")?.toUpperCase();
  return NextResponse.json({ country: country && /^[A-Z]{2}$/.test(country) && country !== "XX" ? country : "KR" },
    { headers: { "Cache-Control": "private, no-store" } });
}
