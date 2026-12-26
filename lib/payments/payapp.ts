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

/**
 * Who may pay right now. PAYAPP_OPEN=all opens payments to everyone; otherwise only the
 * accounts in PAYAPP_TESTERS (comma-separated e-mails) see the buttons and may order, so
 * real payments can be tested in production before the terms and refund policy go live.
 */
export function paymentsOpenFor(config: PayAppConfig | null, email: string | null | undefined): boolean {
  if (!config) return false;
  if (process.env.PAYAPP_OPEN?.trim() === "all") return true;
  const testers = (process.env.PAYAPP_TESTERS ?? "").split(",").map((item) => item.trim().toLowerCase()).filter(Boolean);
  return !!email && testers.includes(email.trim().toLowerCase());
}

/** yyyymmddhhiiss in Korean time, which PayApp compares with its clock (±15 minutes). */
function requestDate(now = new Date()) {
  const korea = new Date(now.getTime() + 9 * 3_600_000);
  return korea.toISOString().replace(/[-:T]/g, "").slice(0, 14);
}

/**
 * Cancels (refunds) a payment through PayApp's REST API. A partial amount cancels part of it.
 * PayApp then sends a cancel feedback call, which takes back the plan and credits.
 * unpaidOnly cancels a request nobody has paid yet and fails, without a refund, once it is paid.
 */
export async function cancelPayment(config: PayAppConfig, mulNo: string, memo: string, partialAmount?: number, unpaidOnly = false): Promise<{ ok: boolean; message: string }> {
  const requestdate = requestDate();
  const body = new URLSearchParams({
    cmd: "paycancel", userid: config.userid, linkkey: config.linkkey, requestdate,
    hash: createHash("sha256").update(`${config.userid}${requestdate}${config.requestkey}`).digest("hex"),
    mul_no: mulNo, cancelmemo: memo.slice(0, 100),
    partcancel: partialAmount ? "1" : "0", ...(partialAmount ? { cancelprice: String(partialAmount) } : {}),
    ...(unpaidOnly ? { cancelmode: "ready" } : {}),
  });
  try {
    const response = await fetch("https://api.payapp.kr/oapi/v2", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded; charset=utf-8" }, body,
    });
    const result = new URLSearchParams(await response.text());
    return { ok: result.get("state") === "1", message: result.get("errorMessage") ?? "" };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "network error" };
  }
}
