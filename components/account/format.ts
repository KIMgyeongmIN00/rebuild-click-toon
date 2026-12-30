import type { Translate } from "@/lib/i18n/translate";

export const formatDateTime = (t: Translate, iso: string) =>
  new Date(iso).toLocaleString(t.tag, { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
export const formatWon = (t: Translate, amount: number) => t("{0}원", amount.toLocaleString(t.tag));
export const formatCredits = (t: Translate, amount: number) => t("{0} 크레딧", amount.toLocaleString(t.tag));
