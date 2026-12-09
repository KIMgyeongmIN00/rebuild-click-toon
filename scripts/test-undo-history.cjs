/* eslint-disable @typescript-eslint/no-require-imports */
// Undo history: node --test scripts/test-undo-history.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const ts = require("typescript");
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, filename);
const { UNDO_LIMIT, createHistory, record, redo, undo } = require("../lib/ui/undo-history.ts");

test("undo and redo walk the recorded states; a new edit drops the redo branch", () => {
  const a = { n: 1 }, b = { n: 2 }, c = { n: 3 }, d = { n: 4 };
  let h = record(record(createHistory(a), b), c);
  h = undo(h);
  assert.equal(h.present, b);
  h = undo(h);
  assert.equal(h.present, a);
  assert.equal(undo(h), h, "nothing before the start");
  h = redo(h);
  assert.equal(h.present, b);
  h = record(h, d);
  assert.equal(h.present, d);
  assert.deepEqual(h.future, []);
  assert.equal(redo(h), h);
  assert.equal(record(h, d), h, "the same state is not a step");
});

test("only the last 80 steps are kept", () => {
  let h = createHistory(0);
  for (let i = 1; i <= 120; i++) h = record(h, i);
  assert.equal(UNDO_LIMIT, 80);
  assert.equal(h.past.length, 80);
  for (let i = 0; i < 90; i++) h = undo(h);
  assert.equal(h.present, 40);
});
