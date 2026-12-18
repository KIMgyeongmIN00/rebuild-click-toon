import { NextResponse } from "next/server";
import { readPlanCatalog } from "@/lib/payments/catalog";
import { FRIENDLY } from "@/lib/ui/friendly-error";

export const dynamic = "force-dynamic";

export async function GET() {
  const catalog = await readPlanCatalog();
  return NextResponse.json(catalog ?? { error: FRIENDLY.planInfo }, {
    status: catalog ? 200 : 503,
    headers: { "Cache-Control": "no-store" },
  });
}
