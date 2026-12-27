import { BRAND_URL } from "./site";

const home = BRAND_URL + "/";
// 소개 페이지 문구가 실제로 바뀐 날. 배포할 때마다 올리지 않는다.
const LANDING_LAST_MODIFIED = "2026-12-27";
const pages = new Map([
  ["/robots.txt", ["text/plain", `User-agent: *\nAllow: /\nSitemap: ${home}sitemap.xml\n`]],
  ["/sitemap.xml", ["application/xml", `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${home}</loc><lastmod>${LANDING_LAST_MODIFIED}</lastmod></url></urlset>`]],
]);

export function landingSearchResponse(path: string, method: string) {
  const page = pages.get(path);
  if (!page) return null;
  const [type, body] = page;
  return new Response(method === "HEAD" ? null : body, {
    headers: { "Content-Type": type + "; charset=utf-8", "Cache-Control": "public, max-age=300" },
  });
}
