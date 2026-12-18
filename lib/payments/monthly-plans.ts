/** Legacy display snapshot and supported plan IDs. Live offers come from payapp_catalog. */
export const PLANS = [
  { id: "basic", name: "Basic", price: 39000, credits: 1000, summary: "가끔 한 컷씩 그리는 분" },
  { id: "pro", name: "Pro", price: 79000, credits: 2400, summary: "매주 연재 컷을 만드는 분" },
  { id: "studio", name: "Studio", price: 149000, credits: 5000, summary: "팀 · 대량 작업" },
] as const;

export type PlanOffer = { id: string; name: string; price: number; credits: number; version: string; summary: string };
export type PlanCatalog = { plans: PlanOffer[]; cost: number; conceptCost: number };

/** Old clients omit the version. Accept only the exact historical display terms. */
export function legacyQuote(plan: typeof PLANS[number]) {
  return [plan.id, plan.price, plan.credits, 20, 10, plan.name].join(":");
}
