/* eslint-disable @typescript-eslint/no-require-imports */
// Publishing a committed job: node --test scripts/test-job-dispatch.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const { test } = require("node:test");
const ts = require("typescript");

require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(
  fs.readFileSync(filename, "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
).outputText, filename);

let failed = [];
let failFinalize = false;
const load = Module._load;
Module._load = function (name, ...args) {
  if (name === "@/lib/ui/friendly-error" || name === "@/lib/server/log") return require(require("node:path").join(__dirname, "..", `${name.slice(2)}.ts`));
  if (name === "@/lib/generation/finalize") return {
    markFailed: async (...call) => { if (failFinalize) throw new Error("db down"); failed.push(call); },
  };
  return load.call(this, name, ...args);
};
const { dispatchGeneration, DISPATCH_FAILED_MESSAGE } = require("../lib/jobs/dispatch.ts");
const quiet = (fn) => async () => { const error = console.error; console.error = () => {}; try { await fn(); } finally { console.error = error; } };

test("a published job is left to the queue", async () => {
  failed = [];
  const sent = [];
  assert.equal(await dispatchGeneration({ enqueue: async (job) => { sent.push(job); } }, "g1"), true);
  assert.deepEqual(sent, [{ generationId: "g1" }]);
  assert.deepEqual(failed, []);
});

test("a job the queue refused is failed (and so refunded) at once", quiet(async () => {
  failed = [];
  assert.equal(await dispatchGeneration({ enqueue: async () => { throw new Error("qstash 500"); } }, "g2", true), false);
  assert.deepEqual(failed, [["g2", DISPATCH_FAILED_MESSAGE, true]]);
}));

test("if failing the job also breaks, the route still answers and the reaper is the backstop", quiet(async () => {
  failFinalize = true;
  assert.equal(await dispatchGeneration({ enqueue: async () => { throw new Error("qstash 500"); } }, "g3"), false);
  failFinalize = false;
}));
