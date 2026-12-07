/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { createServer } = require("node:http");
const { test } = require("node:test");

const backfill = import("./backfill-visual-embeddings.mjs");
const source = { source_kind: "render", source_bucket: "renders", source_path: "mock/render.png", owner_id: "owner-a", visibility: "private" };

test("preflight prices each eligible paid asset and halts above the $10 forecast", async () => {
  const { backfillPlan } = await backfill;
  const plan = backfillPlan([{ ...source, visibility: "public" }, source]);
  assert.deepEqual(plan.sources, { public: 1, operator_curated: 0, private: 1 });
  assert.equal(plan.expectedUsd, 0.00602);
  assert.equal(plan.conservativeAllCallsUsd, 0.036328);
  assert.equal(plan.allowed, true);
  assert.equal(backfillPlan([source], 9_999_000).allowed, false);
  assert.equal(backfillPlan(Array(3400).fill(source)).allowed, false);
});

test("same-owner repeated renders reuse one paid group; other owners and visibility remain separate", async () => {
  const { groupSources } = await backfill;
  assert.deepEqual(groupSources([
    { ...source, source_id: "first" }, { ...source, source_id: "retry" },
    { ...source, owner_id: "owner-b" }, { ...source, visibility: "public" },
  ]).map((group) => group.length), [2, 1, 1]);
});

test("usage-accounted cost includes documented cache hit and cache write rates", async () => {
  const { analysisCostMicros } = await backfill;
  assert.equal(analysisCostMicros({
    input_tokens: 1000, output_tokens: 200,
    input_tokens_details: { cached_tokens: 400, cache_write_tokens: 500 },
  }), 1745);
  assert.equal(analysisCostMicros({ input_tokens: 1000, output_tokens: 200 }), 2000);
  assert.equal(analysisCostMicros({ input_tokens: 1000, output_tokens: null }), null);
  assert.equal(analysisCostMicros({ input_tokens: 10, output_tokens: 1, input_tokens_details: { cached_tokens: 11 } }), null);
});

test("the next request respects existing reservations and missing usage retains the cost bound", async () => {
  const { budgetedCall, ledgerCost } = await backfill;
  const entries = [{ change: 9_999_000, known: 9_999_000 }];
  const ledger = { ...ledgerCost(entries), add(entry) { entries.push(entry); Object.assign(this, ledgerCost(entries)); } };
  let complete;
  const pending = budgetedCall(ledger, 900, () => new Promise((resolve) => { complete = resolve; }), () => 200);
  await assert.rejects(budgetedCall(ledger, 200, () => assert.fail("charged past cap"), () => 0), /budget_cap/);
  complete();
  await pending;
  await assert.rejects(budgetedCall(ledger, 500, () => { throw new Error("timeout"); }, () => 0), /timeout/);
  assert.deepEqual(ledgerCost(entries), { used: 9_999_700, known: 9_999_200 });
  assert.throws(() => ledgerCost([{ change: -1 }]), /invalid_budget_journal/);
});

test("verified render geometry overrides known rig directions without applying to unmatched figure counts", async () => {
  const { mergeRenderGeometry } = await backfill;
  const observed = { composition: { cameraAngle: "low" }, figures: [{ bodyFacing: "front", headFacing: "front" }] };
  assert.equal(mergeRenderGeometry(observed, { figures: [] }), observed);
  const merged = mergeRenderGeometry(observed, { cameraAngle: "high", figures: [{ bodyFacing: "back", headFacing: "unclear" }] });
  assert.deepEqual(merged, { composition: { cameraAngle: "high" }, figures: [{ bodyFacing: "back", headFacing: "front" }] });
});

test("plan is read-only and apply exits before paid calls when the DB audit table is missing", async (t) => {
  const requests = [];
  const server = createServer((req, res) => {
    const endpoint = new URL(req.url, "http://fixture.invalid").pathname.split("/").at(-1);
    requests.push([req.method, endpoint]);
    const data = endpoint === "visual_embedding_sources"
      ? [{ ...source, source_id: "mock-source-id", corpus: "owner" }] : [];
    res.setHeader("Content-Type", "application/json");
    if (endpoint === "ai_call_events") {
      res.statusCode = 404;
      res.end(JSON.stringify({ code: "PGRST205" }));
      return;
    }
    res.end(JSON.stringify(data));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());

  async function run(mode, env = {}) {
    const cli = spawn(process.execPath, ["scripts/backfill-visual-embeddings.mjs", mode], {
      env: {
        ...process.env,
        OPENAI_API_KEY: "", REBUILD_OPENAI_API_KEY: "", REBUILD_OPENAI_PROD_API_KEY: "",
        REBUILD_SUPABASE_URL: `http://127.0.0.1:${server.address().port}`,
        REBUILD_SUPABASE_SECRET_OR_SERVICE_ROLE_KEY: "mock-secret",
        ...env,
      },
    });
    let output = "";
    let errors = "";
    cli.stdout.on("data", (chunk) => { output += chunk; });
    cli.stderr.on("data", (chunk) => { errors += chunk; });
    const status = await new Promise((resolve) => cli.on("close", resolve));
    assert.doesNotMatch(output + errors, /mock-source-id|mock\/render|mock-secret|127\.0\.0\.1/);
    return { status, output, errors };
  }

  const plan = await run("--plan");
  assert.equal(plan.status, 0, plan.errors);
  assert.equal(JSON.parse(plan.output).candidateRows, 1);
  assert.deepEqual(requests.splice(0).sort(), [
    ["GET", "visual_embedding_sources"], ["GET", "visual_embeddings"],
  ]);

  const apply = await run("--apply", { OPENAI_API_KEY: "fixture-only", OPENAI_BASE_URL: "" });
  assert.equal(apply.status, 1);
  assert.equal(apply.errors.trim(), "ai_tracking_unavailable");
  assert.deepEqual(requests.sort(), [
    ["GET", "ai_call_events"], ["GET", "visual_embedding_sources"], ["GET", "visual_embeddings"],
  ]);
});
