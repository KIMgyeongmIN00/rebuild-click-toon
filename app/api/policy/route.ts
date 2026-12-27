import { NextResponse } from "next/server";
import { readServicePolicy } from "@/lib/server/service-policy";

export const dynamic = "force-dynamic";

/** Public display rules for signed-out screens. */
export async function GET() {
  return NextResponse.json(await readServicePolicy(), { headers: { "Cache-Control": "public, max-age=60" } });
}
