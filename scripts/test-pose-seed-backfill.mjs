// The seed vector script plans before it writes. No network: only the pure planning is run here.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { seedPlan, seedRows } from "./backfill-pose-example-seeds.mjs";

const repo = fileURLToPath(new URL("../", import.meta.url));
const { createJiti } = createRequire(import.meta.url)("jiti");
const jiti = createJiti(import.meta.url, { alias: { "@": repo } });
const { POSE_EXAMPLE_SEEDS } = await jiti.import("@/lib/pose/pose-example-seeds");
const summary = await jiti.import("@/lib/rag/pose-example-summary");

test("a first run embeds every seed for well under a cent", () => {
  const rows = seedRows(POSE_EXAMPLE_SEEDS, summary);
  const plan = seedPlan(rows, []);
  assert.equal(plan.embed.length, POSE_EXAMPLE_SEEDS.length);
  assert.equal(plan.unchanged, 0);
  assert.deepEqual(plan.disable, []);
  assert.ok(plan.allowed);
  assert.ok(plan.expectedUsd < 0.001, String(plan.expectedUsd));
  // The stored text is the photo query's own template.
  assert.match(rows[0].summary, /^figure pose v1\. stance: /);
});

test("a rerun embeds only new or changed seeds and disables removed ones", () => {
  const rows = seedRows(POSE_EXAMPLE_SEEDS, summary);
  const existing = rows.map((row) => ({ seed_key: row.key, enabled: true, pose_signature: row.signature, summary: row.summary }));
  existing[1] = { ...existing[1], pose_signature: "0".repeat(64) };
  existing[2] = { ...existing[2], enabled: false };
  existing.push({ seed_key: "preset:retired", enabled: true, pose_signature: "1".repeat(64), summary: "old" });
  existing.push({ seed_key: "preset:already_off", enabled: false, pose_signature: "2".repeat(64), summary: "old" });
  const plan = seedPlan(rows, existing);
  assert.deepEqual(plan.embed, [rows[1].key, rows[2].key]);
  assert.deepEqual(plan.disable, ["preset:retired"]);
  assert.equal(plan.unchanged, rows.length - 2);
  assert.throws(() => seedPlan([...rows, rows[0]], []), /seed_list_invalid/);
});

test("the script only writes and calls the provider under --apply, with the audit ledger checked first", () => {
  const source = readFileSync(new URL("./backfill-pose-example-seeds.mjs", import.meta.url), "utf8");
  const applyGate = source.indexOf("if (!apply ||");
  assert.ok(applyGate > 0);
  for (const call of ["embedSceneSummary(", "store_pose_example_seed", "disable_pose_example_seeds", "ai_call_events\").insert"]) {
    assert.ok(source.indexOf(call) > applyGate, call);
  }
  assert.ok(source.indexOf("ai_tracking_unavailable") < source.indexOf("embedSceneSummary("));
  assert.match(source, /operation: "pose_example_seed_embedding"/);
});
