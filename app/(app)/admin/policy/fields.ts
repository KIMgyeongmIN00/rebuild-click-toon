/** Policy values an administrator may change. The database holds the allowed keys and ranges (0031). */
export type PolicyField = { key: string; label: string; unit: string; /** Written as a number in the terms or the refund policy. */ legal?: boolean };

export const POLICY_GROUPS: { title: string; note: string; fields: PolicyField[] }[] = [
  { title: "무료 이용", note: "모든 무료 회원에게 다음 요청부터 적용돼요.", fields: [
    { key: "free.daily_free_credits", label: "무료 생성 최대 횟수", unit: "회", legal: true },
    { key: "free_return_hours", label: "쓴 1회가 돌아오는 시간", unit: "시간", legal: true },
  ] },
  { title: "크레딧 단가", note: "이미 산 크레딧에도 바로 적용돼요.", fields: [
    { key: "pose_credit_cost", label: "포즈 이미지 1회", unit: "크레딧", legal: true },
    { key: "concept_credit_cost", label: "AI 컨셉아트 1회", unit: "크레딧", legal: true },
  ] },
  { title: "이용 횟수", note: "무료 회원과 이용권 회원에게 똑같이 적용돼요.", fields: [
    { key: "generation_hourly_limit", label: "이미지 생성 · 1시간", unit: "회" },
    { key: "photo_hourly_limit", label: "사진 분석 · 1시간", unit: "회" },
    { key: "character_daily_limit", label: "캐릭터 등록 · 24시간", unit: "회" },
    { key: "quality_retry_limit", label: "같은 작품 다시 만들기", unit: "회" },
  ] },
  { title: "이용권", note: "새 주문부터 적용돼요. 이미 결제한 주문은 그대로예요.", fields: (["basic", "pro", "studio"] as const).flatMap((id) => {
    const name = { basic: "Basic", pro: "Pro", studio: "Studio" }[id];
    // The refund policy works through an example with Basic's price and credits.
    return [{ key: `${id}.price_krw`, label: `${name} 가격`, unit: "원", legal: id === "basic" }, { key: `${id}.monthly_credits`, label: `${name} 지급`, unit: "크레딧", legal: id === "basic" }];
  }) },
];
export const POLICY_FIELDS = POLICY_GROUPS.flatMap((group) => group.fields);
