/** Display plans mirror DB plans. Checkout checks the price and grants the DB credit amount. */
export const PLANS = [
  { id: "basic", name: "Basic", price: 39000, credits: 1000, summary: "가끔 한 컷씩 그리는 분" },
  { id: "pro", name: "Pro", price: 79000, credits: 2400, summary: "매주 연재 컷을 만드는 분" },
  { id: "studio", name: "Studio", price: 149000, credits: 5000, summary: "팀 · 대량 작업" },
] as const;
