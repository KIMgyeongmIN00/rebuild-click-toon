import { paymentUnavailable } from "@/lib/payments/beta-disabled";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// 신규 리빌드의 베타 기간에는 어떤 클라이언트도 신규 주문을 만들 수 없다.
export async function POST() {
  return paymentUnavailable();
}
