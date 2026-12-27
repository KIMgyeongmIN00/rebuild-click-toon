"use client";

import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { paymentStatusQuery } from "@/lib/data/queries";
import type { PlanOffer } from "@/lib/payments/monthly-plans";
import { PayAppButton } from "./payapp-button";

/** A plan card's button. The server says whether this viewer may pay and whether a pass is active. */
export function PlanAction({ plan, priceNote }: { plan: PlanOffer; priceNote: string }) {
  const { data } = useQuery(paymentStatusQuery);
  if (!data) return <Button disabled className="w-full">결제하기</Button>;
  if (!data.enabled) return <Button disabled className="w-full">결제 준비 중</Button>;
  // One pass at a time: while one is active, show until when instead of the button.
  if (data.active) return <Button disabled className="w-full">{data.active.name} 이용 중 · {new Date(data.active.until).toLocaleDateString("ko-KR")}까지</Button>;
  return <PayAppButton plan={plan} priceNote={priceNote} signedIn={data.signedIn} />;
}
