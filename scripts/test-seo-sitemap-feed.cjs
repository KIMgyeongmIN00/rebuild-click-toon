/* eslint-disable @typescript-eslint/no-require-imports */
// Sitemap dates and /feed/{slug} 404s: node --test scripts/test-seo-sitemap-feed.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const test = require("node:test");
const ts = require("typescript");
require.extensions[".tsx"] = require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText, filename);

const root = path.join(__dirname, "..");
const rows = { generations: [], saved_poses: [] };
let failWith = null;
function from(table) {
  const filters = [];
  const chain = {
    select: () => chain,
    eq: (col, value) => { filters.push((row) => row[col] === value); return chain; },
    neq: (col, value) => { filters.push((row) => row[col] !== value); return chain; },
    is: (col, value) => { filters.push((row) => (row[col] ?? null) === value); return chain; },
    maybeSingle: async () => failWith
      ? { data: null, error: failWith }
      : { data: rows[table].find((row) => filters.every((keep) => keep(row))) ?? null, error: null },
  };
  return chain;
}
const load = Module._load;
Module._load = function (name, ...args) {
  if (name === "@/lib/supabase/server") return { RESULT_BUCKET: "results", serverSupabase: () => ({ from }) };
  if (name === "@/lib/server/saved-poses") return { toEntry: async () => ({}), withoutCharacters: (entry) => entry };
  if (name === "@/types/pose") return { figureSchema: {}, poseStateSchema: { shape: {} } };
  if (name.startsWith("@/")) return require(path.join(root, name.slice(2)));
  return load.call(this, name, ...args);
};
const { feedSlugExists } = require(path.join(root, "lib/server/feed.ts"));
const { PUBLIC_PAGES } = require(path.join(root, "lib/seo/site.ts"));
const sitemap = require(path.join(root, "app/sitemap.ts")).default;

const ID = "11111111-2222-3333-4444-555555555555";

test("every sitemap entry carries a real calendar date", () => {
  const entries = sitemap();
  assert.equal(entries.length, PUBLIC_PAGES.length);
  for (const entry of entries) {
    assert.match(String(entry.lastModified), /^\d{4}-\d{2}-\d{2}$/, entry.url);
    assert.ok(!Number.isNaN(Date.parse(entry.lastModified)), entry.url);
  }
});

test("feed slugs exist only when public", async () => {
  rows.generations = [{ id: ID, visibility: "private", status: "done" }];
  rows.saved_poses = [];
  assert.equal(await feedSlugExists(ID, []), false, "private result");
  rows.generations[0].visibility = "composition";
  assert.equal(await feedSlugExists(ID, []), true, "public result");
  rows.generations[0].status = "failed";
  assert.equal(await feedSlugExists(ID, []), false, "unfinished result");

  rows.generations = [];
  rows.saved_poses = [{ id: ID, visibility: "public", deleted_at: "2026-11-30" }];
  assert.equal(await feedSlugExists(ID, []), false, "deleted pose");
  rows.saved_poses[0].deleted_at = null;
  assert.equal(await feedSlugExists(ID, []), true, "public pose");
});

test("examples and malformed slugs are decided without the database", async () => {
  assert.equal(await feedSlugExists("ex-hug", ["hug"]), true);
  assert.equal(await feedSlugExists("ex-nope", ["hug"]), false);
  assert.equal(await feedSlugExists("not-a-uuid", []), false);
});

test("a lookup error lets the page try instead of a false 404", async () => {
  failWith = new Error("db down");
  assert.equal(await feedSlugExists(ID, []), true);
  failWith = null;
});

const landing = require("../app/landing/page.tsx");
const renderLanding = () => require("react-dom/server").renderToStaticMarkup(landing.default());

test("www pre-renders the landing page with canonical metadata and structured data", () => {
  assert.equal(landing.dynamic, "error");
  assert.equal(landing.metadata.alternates.canonical, "https://www.clicktoon.site/");
  const html = renderLanding();
  assert.ok(html.includes('href="https://app.clicktoon.site/workshop"'));
  const graph = JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/)[1])["@graph"];
  assert.deepEqual(graph.map(item => item["@type"]), ["Organization", "WebSite", "SoftwareApplication", "FAQPage"]);
  for (const item of graph[3].mainEntity) assert.ok(html.includes(item.name) && html.includes(item.acceptedAnswer.text));
  assert.equal(graph[1].url, "https://www.clicktoon.site/");
});

test("www root rewrites internally and keeps search files separate", async () => {
  const { NextRequest } = require("next/server");
  const proxy = require("../proxy.ts").default;
  const request = (path, method = "GET", host = "www.clicktoon.site") =>
    proxy(new NextRequest("https://" + host + path, { method, headers: { host } }));
  const read = async path => (await request(path)).text();
  for (const method of ["GET", "HEAD"]) {
    const response = await request("/?from=search", method);
    assert.equal(response.headers.get("x-middleware-rewrite"), "https://www.clicktoon.site/landing?from=search");
  }
  for (const asset of ["/_next/static/chunks/style.css", "/ex-feed/action-haru.webp", "/opengraph-image.png"]) {
    assert.equal((await request(asset)).headers.get("x-middleware-next"), "1");
  }
  assert.equal((await request("/landing", "GET", "app.clicktoon.site")).status, 404);
  assert.ok((await read("/robots.txt")).includes("https://www.clicktoon.site/sitemap.xml"));
  assert.ok((await read("/sitemap.xml")).includes("<loc>https://www.clicktoon.site/</loc>"));
  assert.equal((await request("/robots.txt", "HEAD")).body, null);
  assert.equal((await request("/", "POST")).status, 405);
  assert.equal((await request("/api/test")).status, 404);
});

test("www search files reach the proxy without changing app search routes", async () => {
  const { NextRequest } = require("next/server");
  const { unstable_doesMiddlewareMatch } = require("next/experimental/testing/server");
  const { config, default: proxy } = require("../proxy.ts");
  for (const path of ["/robots.txt", "/sitemap.xml", "/api/example", "/llms.txt"]) {
    for (const host of ["www.clicktoon.site", "app.clicktoon.site"]) {
      const url = "https://" + host + path;
      const headers = { host };
      const landing = host === "www.clicktoon.site";
      assert.equal(unstable_doesMiddlewareMatch({ config, url, headers }), true, url);
      const response = await proxy(new NextRequest(url, { headers }));
      if (!landing) {
        assert.equal(response.headers.get("x-middleware-next"), "1");
        continue;
      }
      assert.equal(response.status, path.startsWith("/api/") ? 404 : 200);
      if (path === "/llms.txt") assert.equal(response.headers.get("x-middleware-next"), "1");
    }
  }
});

test("landing prioritizes browsing compositions over manual posing", async () => {
  const html = renderLanding();
  assert.match(landing.metadata.title.absolute, /클릭툰\(ClickToon\).*AI 웹툰 한 컷 만들기/);
  assert.equal(html.match(/<h1\b/g).length, 1);
  assert.ok(html.includes('href="https://app.clicktoon.site/#feed"'));
  assert.ok(html.indexOf("#feed") < html.indexOf("/workshop"));
  assert.match(fs.readFileSync(path.join(root, "components/home/composition-feed.tsx"), "utf8"), /id="feed"/);
  const images = [...html.matchAll(/<img [^>]*src="([^"]+)"/g)];
  assert.ok(images.length >= 2);
  for (const [, src] of images) assert.ok(fs.existsSync(path.join(root, "public", new URL(src, "https://www.clicktoon.site").pathname)), src);
});

test("production hosts upgrade HTTP with the original path and query before routing", async () => {
  const { NextRequest } = require("next/server");
  const proxy = require("../proxy.ts").default;
  for (const host of ["www.clicktoon.site", "app.clicktoon.site"]) {
    for (const path of ["/", "/missing?from=a%20b&x=2", "/robots.txt", "/_next/static/a.css", "/api/example"]) {
      const res = await proxy(new NextRequest("http://" + host + path));
      assert.equal(res.status, 308);
      assert.equal(res.headers.get("location"), "https://" + host + path);
    }
    const forwarded = await proxy(new NextRequest("http://localhost:3000/robots.txt", {
      headers: { host, "x-forwarded-proto": "https" },
    }));
    assert.equal(forwarded.status, 200);
    const missing = await proxy(new NextRequest("https://" + host + "/bad-address"));
    assert.equal(missing.status, 404);
    assert.equal(missing.headers.get("x-robots-tag"), "noindex");
    assert.ok(missing.headers.get("x-middleware-rewrite"));
  }
  const local = await proxy(new NextRequest("http://localhost:1059/robots.txt"));
  assert.equal(local.status, 200);
});

test("apex redirects directly to HTTPS www, preserving paths and query parameters", async () => {
  const { NextRequest } = require("next/server");
  const proxy = require("../proxy.ts").default;
  for (const protocol of ["http", "https"]) {
    for (const path of ["/", "/?utm_source=brand", "/missing?x=a%20b&x=2", "/robots.txt", "/sitemap.xml"]) {
      const response = await proxy(new NextRequest(protocol + "://clicktoon.site" + path));
      assert.equal(response.status, 301);
      assert.equal(response.headers.get("location"), "https://www.clicktoon.site" + path);
    }
  }
});

test("every app screen is public or listed as protected, so none turns into a 404", async () => {
  // Signed out, so the session check answers without a network call.
  process.env.NEXT_PUBLIC_SUPABASE_URL ||= "http://127.0.0.1:9";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||= "test";
  const { NextRequest } = require("next/server");
  const proxy = require("../proxy.ts").default;
  const app = path.join(root, "app");
  const pages = fs.readdirSync(app, { recursive: true }).filter((file) => path.basename(file) === "page.tsx")
    .map((file) => "/" + path.dirname(file).split(path.sep).filter((part) => part !== "." && !part.startsWith("(")).join("/"))
    .filter((page) => page !== "/landing").map((page) => page.replace(/\[[^\]]+\]/g, ID));
  assert.ok(pages.includes("/admin/policy") && pages.length > 20);
  for (const page of pages) {
    const response = await proxy(new NextRequest("https://app.clicktoon.site" + page, { headers: { host: "app.clicktoon.site" } }));
    assert.notEqual(response.status, 404, page);
  }
});

test("the app has no footer, so the profile menu links the policies and the business details", () => {
  const menu = fs.readFileSync(path.join(root, "components/profile-menu.tsx"), "utf8");
  const shared = menu.slice(menu.lastIndexOf("</>}"));
  for (const href of ['"/policy/terms"', '"/policy/privacy"', "{`${BRAND_URL}/#business`}"]) assert.ok(shared.includes("href=" + href), href);
  assert.match(renderLanding(), /<dl id="business"/);
});
