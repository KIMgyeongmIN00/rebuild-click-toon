/* eslint-disable @typescript-eslint/no-require-imports */
// In-process route tests with an expired session. Service clients and network are unavailable.
const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");
const policy = require("./sprint-privacy-routes.json");
const calls = [];
const blocked = name => () => { calls.push(name); throw new Error("unexpected " + name); };
global.fetch = blocked("fetch");
const services = {
  "next/server": { NextResponse: Response, after: blocked("after") },
  "@/lib/supabase/server": { serverSupabase: blocked("service database"), RESULT_BUCKET: "results", REF_BUCKET: "refs" },
  "@/lib/supabase/session": { getSessionUser: async () => null },
  "@opennextjs/cloudflare": { getCloudflareContext: blocked("storage") },
  "@/lib/payments/payapp": { payAppConfig: () => ({}), paymentsOpenFor: blocked("payment") },
  "@/lib/jobs/qstash": { qstashConfigured: () => true, verifyQstashRequest: async () => false },
  "@/lib/analytics/server": { trackServer: blocked("tracking") },
};
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText, filename);
const load = Module._load;
Module._load = function (name, ...args) {
  if (Object.hasOwn(services, name)) return services[name];
  return load.call(this, name.startsWith("@/") ? path.resolve(name.slice(2)) : name, ...args);
};
const jobs = policy.signed.filter(spec => fs.existsSync("app/api/" + spec.split(" ")[1] + "/route.ts"));
for (const spec of [...policy.memberOwn, ...policy.memberInteraction, ...policy.admin, ...jobs]) {
  test((jobs.includes(spec) ? "LIMIT-01 unsigned job · " : "AUTH-01 expired session · ") + spec, async () => {
    const [method, route] = spec.split(" ");
    const handler = require("../app/api/" + route + "/route.ts")[method];
    const req = new Request("https://fixture.invalid/", { method, headers: { origin: "https://fixture.invalid" } });
    req.nextUrl = new URL(req.url);
    calls.length = 0;
    const response = await handler(req, { params: Promise.resolve({}) });
    assert.equal(response.status, policy.admin.includes(spec) ? 404 : 401);
    assert.deepEqual(calls, []);
    const text = await response.text();
    if (text) assert.deepEqual(Object.keys(JSON.parse(text)), ["error"]);
  });
}
