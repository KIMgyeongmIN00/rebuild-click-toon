import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Where PayApp sends the buyer after paying (it POSTs, with skip_cstpage=y).
 * Nothing here is trusted: it only forwards to /charge/success, which reads the
 * order that PayApp's server-to-server feedback call completed.
 */
function back(req: Request) {
  const url = new URL(req.url);
  const order = url.searchParams.get("order") ?? "";
  const target = new URL("/charge/success", url.origin);
  if (/^pa_[0-9a-f]{32}$/.test(order)) target.searchParams.set("order", order);
  return NextResponse.redirect(target, 303);
}

export const GET = back;
export const POST = back;
