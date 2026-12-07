import { NextResponse } from "next/server";
import { FRIENDLY } from "@/lib/ui/friendly-error";

// 설정 누락으로 결제가 열리지 않도록 별도 승인·구현 전까지 고정 차단한다.
export function paymentUnavailable() {
  return NextResponse.json(
    { error: FRIENDLY.paymentsDisabled, code: "PAYMENTS_DISABLED" },
    { status: 503, headers: { "Cache-Control": "no-store" } },
  );
}
