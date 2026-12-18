import { NextResponse } from "next/server";
import { FRIENDLY } from "@/lib/ui/friendly-error";

export function paymentUnavailable() {
  return NextResponse.json(
    { error: FRIENDLY.paymentsDisabled, code: "PAYMENTS_DISABLED" },
    { status: 503, headers: { "Cache-Control": "no-store" } },
  );
}
