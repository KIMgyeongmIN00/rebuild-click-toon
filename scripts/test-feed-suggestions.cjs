/* eslint-disable @typescript-eslint/no-require-imports */
// "이런 포즈는 어때요?" on an empty home search: node --test scripts/test-feed-suggestions.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const ts = require("typescript");
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, filename);
const { pickSuggestions, relatedness, shouldSuggest, SUGGESTION_LIMIT } = require("../lib/feed/suggestions.ts");

const candidate = (key, texts, extra = {}) => ({ key, texts, figureCount: 1, popularity: 0, fullSize: false, ...extra });
const keys = (list) => list.map((item) => item.key);

test("suggests only for a finished, successful search with no results", () => {
  const empty = { query: "악수", results: 0, loading: false, error: false };
  assert.equal(shouldSuggest(empty), true);
  assert.equal(shouldSuggest({ ...empty, results: 1 }), false);
  assert.equal(shouldSuggest({ ...empty, loading: true }), false);
  assert.equal(shouldSuggest({ ...empty, error: true }), false);
  assert.equal(shouldSuggest({ ...empty, query: "  " }), false);
  assert.equal(shouldSuggest({ ...empty, query: "손" }), false);
});

test("closeness: whole word over cue over a piece of a word, and two-person wording", () => {
  const sit = { texts: ["의자에 앉기", "앉기"], figureCount: 1 };
  assert.ok(relatedness("앉기", sit) > relatedness("앉아서", sit));
  assert.ok(relatedness("앉아서", sit) > 0);
  assert.ok(relatedness("의자왕", sit) > 0);
  assert.equal(relatedness("우주선", sit), 0);
  assert.ok(relatedness("우산을 같이 쓴 두 사람", { texts: ["악수"], figureCount: 2 }) > 0);
  assert.equal(relatedness("우산을 같이 쓴 두 사람", { texts: ["점프"], figureCount: 1 }), 0);
});

test("related first, popular and given order fill the rest, one card per composition", () => {
  const picked = pickSuggestions("악수", [
    candidate("preset:jump", ["점프"]),
    candidate("preset:run", ["달리기"], { popularity: 9 }),
    candidate("duo:handshake", ["악수"], { figureCount: 2 }),
    candidate("preset:jump", ["합격 점프"]),
  ]);
  assert.deepEqual(keys(picked), ["duo:handshake", "preset:run", "preset:jump"]);
});

test("a full-size picture is loaded only when it is related", () => {
  const list = [
    candidate("result:a", ["현대 웹툰"], { fullSize: true, popularity: 99 }),
    candidate("result:b", ["악수 장면"], { fullSize: true }),
    candidate("duo:handshake", ["악수"]),
  ];
  assert.deepEqual(keys(pickSuggestions("악수", list)), ["duo:handshake", "result:b"]);
});

test("with nothing related it offers popular then default picks, capped", () => {
  const list = Array.from({ length: 20 }, (_, index) => candidate(`preset:${index}`, ["x"], { popularity: index === 15 ? 3 : 0 }));
  const picked = pickSuggestions("우주선", list);
  assert.equal(picked.length, SUGGESTION_LIMIT);
  assert.deepEqual(keys(picked).slice(0, 3), ["preset:15", "preset:0", "preset:1"]);
});
