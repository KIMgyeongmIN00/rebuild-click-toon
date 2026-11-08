import { paymentUnavailable } from "@/lib/payments/beta-disabled";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// 레거시 심사 결제는 별도 프로젝트에서만 유지한다.
export async function POST() {
  return paymentUnavailable();
}
