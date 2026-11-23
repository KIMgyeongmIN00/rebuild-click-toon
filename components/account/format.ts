const dateTime = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
export const formatDateTime = (iso: string) => dateTime.format(new Date(iso));
export const formatWon = (amount: number) => `${amount.toLocaleString("ko-KR")}원`;
export const formatCredits = (amount: number) => `${amount.toLocaleString("ko-KR")} 크레딧`;
