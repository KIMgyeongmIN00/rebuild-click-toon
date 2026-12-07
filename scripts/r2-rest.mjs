import { setTimeout as delay } from "node:timers/promises";

export const IMAGE_R2_BUCKET = "clicktoon-rebuild-images";

export function encodeObjectPath(path) {
  const segments = path.split("/");
  if (segments.some((part) => !part || part === "." || part === "..")) throw new Error("Invalid object path");
  return segments.map(encodeURIComponent).join("/");
}

export function createR2Client(bucketName = IMAGE_R2_BUCKET, { env = process.env, fetchImpl = fetch } = {}) {
  const account = env.CLOUDFLARE_ACCOUNT_ID ?? env.REBUILD_CLOUDFLARE_ACCOUNT_ID;
  const token = env.CLOUDFLARE_API_TOKEN ?? env.REBUILD_CLOUDFLARE_ACCOUNT_API_TOKEN;
  if (!account || !token) throw new Error("Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN");
  const origin = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(account)}/r2/buckets/${encodeURIComponent(bucketName)}/objects`;

  async function request(url, method, body, contentType) {
    const headers = { Authorization: `Bearer ${token}` };
    if (contentType) headers["Content-Type"] = contentType;
    for (let attempt = 0; ; attempt++) {
      let response;
      try {
        response = await fetchImpl(url, {
          method, headers, body, redirect: "error",
          signal: AbortSignal.timeout(120_000),
        });
      } catch {
        if (attempt >= 3) throw new Error(`R2 ${method} network failure`);
        await delay(1000 * 2 ** attempt);
        continue;
      }
      if (response.ok || response.status === 404) return response;
      const status = response.status;
      await response.body?.cancel().catch(() => {});
      if (attempt >= 5 || (status !== 429 && status < 500)) throw new Error(`R2 ${method} failed (${status})`);
      const retryAfter = Number(response.headers.get("retry-after"));
      const seconds = retryAfter || (status === 429 ? 15 : 2) * 2 ** attempt;
      await delay(1000 * Math.min(seconds, 300));
    }
  }

  async function resultOf(response, action) {
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      throw new Error(`R2 ${action} failed (${response.status})`);
    }
    const payload = await response.json().catch(() => null);
    if (!payload?.success) throw new Error(`R2 ${action} returned an invalid response`);
    return payload;
  }

  return {
    async get(key) {
      const response = await request(`${origin}/${encodeObjectPath(key)}`, "GET");
      if (response.status !== 404) return response;
      await response.body?.cancel().catch(() => {});
      return null;
    },
    async put(key, bytes, contentType) {
      const response = await request(`${origin}/${encodeObjectPath(key)}`, "PUT", bytes, contentType);
      return (await resultOf(response, "upload")).result;
    },
    async *list() {
      let cursor;
      do {
        const params = new URLSearchParams({ per_page: "1000" });
        if (cursor) params.set("cursor", cursor);
        const response = await request(`${origin}?${params}`, "GET");
        const { result, result_info: page } = await resultOf(response, "list");
        if (!Array.isArray(result)) throw new Error("R2 list returned an invalid page");
        yield* result;
        if (!page?.is_truncated) break;
        if (!page.cursor || page.cursor === cursor) throw new Error("R2 list did not advance");
        cursor = page.cursor;
      } while (cursor);
    },
  };
}
