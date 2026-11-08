import { NextResponse } from "next/server";

// 설정 누락으로 결제가 열리지 않도록 별도 승인·구현 전까지 고정 차단한다.
export function paymentUnavailable() {
  return NextResponse.json(
    { error: "베타 기간에는 결제를 이용할 수 없습니다.", code: "PAYMENTS_DISABLED" },
    { status: 503, headers: { "Cache-Control": "no-store" } },
  );
}
