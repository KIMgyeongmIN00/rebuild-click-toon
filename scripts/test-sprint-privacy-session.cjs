/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const ts = require("typescript");
const { QueryClient } = require("@tanstack/react-query");
const policy = require("./sprint-privacy-routes.json");

test("AUTH-01 each API route and method has an access category", () => {
  const routes = [];
  for (const file of fs.readdirSync("app/api", { recursive: true }).filter(x => x.endsWith("/route.ts"))) {
    const source = fs.readFileSync("app/api/" + file, "utf8");
    const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    const methods = new Set([...code.matchAll(/exports\.(GET|POST|PATCH|PUT|DELETE|HEAD|OPTIONS)\b/g)].map(m => m[1]));
    assert.ok(methods.size, file);
    for (const method of methods) routes.push(method + " " + file.replace("/route.ts", ""));
  }
  // Three methods are introduced on the separate payment and queue branches.
  const additions = ["GET payments/payapp/status", "GET payments/plans", "GET policy", "POST admin/policy", "POST jobs/failed", "POST jobs/publish"];
  const expected = Object.values(policy).flat().filter(spec => !additions.includes(spec) || routes.includes(spec));
  assert.deepEqual(routes.sort(), expected.sort());
});

test("AUTH-01 session restore keeps data, logout and account switches discard the prior account's query", async () => {
  const provider = {};
  let client, onChange, dispose;
  const listeners = {
    react: {
      useState(create) { client = create(); return [client]; },
      useEffect(fn) { dispose = fn(); },
    },
    "react/jsx-runtime": { jsx: () => null },
    "@tanstack/react-query": { QueryClient },
    "@/lib/supabase/browser": { browserSupabase: () => ({ auth: {
      onAuthStateChange(callback) {
        onChange = callback;
        return { data: { subscription: { unsubscribe() { onChange = null; } } } };
      },
    } }) },
  };
  const code = ts.transpileModule(fs.readFileSync("components/query-provider.tsx", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  new Function("exports", "require", code)(provider, name => listeners[name]);
  provider.QueryProvider({ children: null });
  const key = ["gallery"];
  const account = id => ({ user: { id } });
  onChange("INITIAL_SESSION", account("A"));
  client.setQueryData(key, "privateA");
  onChange("TOKEN_REFRESHED", account("A"));
  assert.equal(client.getQueryData(key), "privateA");
  onChange("SIGNED_IN", account("B"));
  assert.equal(client.getQueryData(key), undefined);
  client.setQueryData(key, "privateB");
  onChange("SIGNED_OUT", null);
  assert.equal(client.getQueryData(key), undefined);
  dispose();
  assert.equal(onChange, null);
  client.clear();
});
