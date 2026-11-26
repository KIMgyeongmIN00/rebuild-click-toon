import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Server only. PayApp (https://docs.payapp.kr) one-time payments for the monthly plan passes.
 * The buyer pays in PayApp's window (payapp-lite.js); the result arrives as a
 * server-to-server POST to the feedback URL, which is the only place an order is
 * completed. Keys come from the seller admin's 설정 tab and never reach the browser,
 * except the seller id and shop name, which payapp-lite needs anyway.
 */
export type PayAppConfig = { userid: string; linkkey: string; linkval: string; requestkey: string; shopname: string; appUrl: string };

export const PAYAPP_SCRIPT = "https://lite.payapp.kr/public/api/v2/payapp-lite.js";

/** null until every key is set: payments stay closed instead of half-working. */
export function payAppConfig(): PayAppConfig | null {
  const userid = process.env.PAYAPP_USERID?.trim();
  const linkkey = process.env.PAYAPP_LINKKEY?.trim();
  const linkval = process.env.PAYAPP_LINKVAL?.trim();
  const requestkey = process.env.PAYAPP_REQUESTKEY?.trim();
  const appUrl = (process.env.APP_URL ?? "").replace(/\/+$/, "");
  if (!userid || !linkkey || !linkval || !requestkey || !/^https?:\/\//.test(appUrl)) return null;
  return { userid, linkkey, linkval, requestkey, shopname: process.env.PAYAPP_SHOPNAME?.trim() || "클릭툰", appUrl };
}

function same(a: string | null, b: string): boolean {
  if (a === null) return false;
  const left = Buffer.from(a), right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * Checks a feedback call the way PayApp requires: seller id, 연동 KEY and 연동 VALUE
 * match, and hash = sha256(userid + responsedate + 결제 KEY). The price is checked
 * against the stored order by the caller.
 */
export function verifyFeedback(form: URLSearchParams, config: PayAppConfig): boolean {
  const hash = createHash("sha256").update(`${config.userid}${form.get("responsedate") ?? ""}${config.requestkey}`).digest("hex");
  return same(form.get("userid"), config.userid)
    && same(form.get("linkkey"), config.linkkey)
    && same(form.get("linkval"), config.linkval)
    && same((form.get("hash") ?? "").toLowerCase(), hash);
}

/** pay_state values from the feedback call. */
export const PAY_STATE = {
  requested: "1",
  paid: "4",
  waiting: "10",
  canceled: new Set(["8", "9", "16", "31", "32", "64"]),
  partialCancel: new Set(["70", "71"]),
} as const;
