/* eslint-disable @typescript-eslint/no-require-imports */
// Feed card box: aspect fallback, reserved box size, stable column placement, and the public
// result payload (aspect added, no user_id/owner/character_id). node --test scripts/test-feed-card-box.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const test = require("node:test");
const ts = require("typescript");
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, filename);

const OWNER = "5b0f7a52-1c2d-4e3f-8a9b-0c1d2e3f4a5b";
const load = Module._load;
Module._load = function (name, ...args) {
  if (name === "server-only") return {};
  if (name === "@/lib/supabase/server") return { serverSupabase: () => ({}) };
  if (name === "@/lib/server/creators") return { authorsFor: async () => new Map() };
  return load.call(this, name, ...args);
};
const resolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
  if (request.startsWith("@/")) request = require("node:path").join(__dirname, "..", request.slice(2));
  return resolve.call(this, request, ...rest);
};

const box = require("../lib/feed/card-box.ts");
const { toResultItem } = require("../lib/server/feed.ts");

test("aspect falls back to 3:4 for null, missing and unknown values", () => {
  assert.equal(box.aspectToRatio(null), 0.75);
  assert.equal(box.aspectToRatio(undefined), 0.75);
  assert.equal(box.aspectToRatio(""), 0.75);
  assert.equal(box.aspectToRatio("7:5"), 0.75);
  assert.equal(box.aspectToRatio("constructor"), 0.75);
  assert.equal(box.aspectToRatio("1:1"), 1);
  assert.equal(box.aspectToRatio("9:16"), 9 / 16);
  assert.equal(box.aspectToRatio("16:9"), 16 / 9);
  assert.equal(box.aspectToRatio("4:3"), 4 / 3);
  for (const bad of [0, -1, NaN, Infinity, "0.5", null, undefined]) assert.equal(box.safeRatio(bad), 0.75);
  assert.equal(box.safeRatio(1.5), 1.5);
});

test("box size is whole pixels and the card height adds the fixed caption", () => {
  assert.deepEqual(box.cardBox(0.75, 480), { width: 480, height: 640 });
  assert.deepEqual(box.cardBox(1, 200), { width: 200, height: 200 });
  assert.deepEqual(box.cardBox(16 / 9, 240), { width: 240, height: 135 });
  assert.deepEqual(box.cardBox(undefined, 300), { width: 300, height: 400 }, "no ratio: 3:4");
  assert.equal(box.cardHeight(1, 200), 200 + box.CARD_CAPTION_HEIGHT);
  assert.equal(box.CARD_CAPTION_HEIGHT, 96);
});

test("column placement is greedy, depends only on earlier cards, and never moves placed cards", () => {
  const ratios = [0.75, 1, 16 / 9, 9 / 16, 0.75, 1, 4 / 3, 0.75, 1, 0.75];
  const full = box.placeInColumns(ratios, 3);
  assert.deepEqual(full.flat().sort((a, b) => a - b), ratios.map((_, index) => index), "every card once");
  for (let count = 1; count < ratios.length; count += 1) {
    const prefix = box.placeInColumns(ratios.slice(0, count), 3);
    prefix.forEach((column, index) => assert.deepEqual(full[index].filter((card) => card < count), column, `prefix ${count} column ${index}`));
  }
  assert.deepEqual(box.placeInColumns([0.75, 0.75, 0.75], 2), [[0, 2], [1]]);
  assert.equal(box.placeInColumns([0.75], 0).length, 1, "at least one column");
});

test("the CSS layout puts every card where measured heights would, at 2, 3 and 4 columns", () => {
  const ratios = [0.75, 1, 16 / 9, 9 / 16, 4 / 3, 2 / 3, 1, 0.75, 16 / 9, 1];
  const { list, cards } = box.feedLayout(ratios);
  // Evaluates the generated calc()/max() for a feed `feed` px wide.
  const px = (css, feed) => Function(`const max = Math.max; return ${css.replaceAll("calc", "").replaceAll("100cqw", String(feed)).replaceAll("px", "")}`)();
  for (const [columns, feed] of [[2, 328], [2, 700], [3, 735], [4, 1104]]) {
    const width = (feed - (columns - 1) * box.CARD_GAP) / columns;
    assert.ok(Math.abs(px(list[`--w${columns}`], feed) - width) < 0.01);
    const bottoms = box.placeInColumns(ratios, columns).map((indexes, column) => {
      let top = 0;
      for (const index of indexes) {
        assert.ok(Math.abs(px(cards[index][`--l${columns}`], feed) - column * (width + box.CARD_GAP)) < 0.05, `left of ${index}`);
        assert.ok(Math.abs(px(cards[index][`--t${columns}`], feed) - top) < 0.05, `top of ${index}`);
        const picture = box.cardBox(ratios[index], box.PICTURE_BOX_WIDTH);
        top += 2 + (width - 2) * picture.height / picture.width + box.CARD_CAPTION_HEIGHT + box.CARD_GAP;
      }
      return top - box.CARD_GAP;
    });
    assert.ok(Math.abs(px(list[`--h${columns}`], feed) - Math.max(...bottoms)) < 0.05, "list height");
  }
  assert.equal(px(box.feedLayout([]).list["--h2"], 328), 0, "an empty list has no height");
});

test("public result payload has aspect and no user_id/owner/character_id", async () => {
  const row = (pose) => ({ id: "00000000-0000-4000-8000-000000000001", owner: OWNER, pose, result_path: `${OWNER}/x.png`, visibility: "composition", created_at: "2026-12-06T00:00:00Z" });
  const counts = { uses: 0, likes: 0, liked: false, mine: false };
  const wide = await toResultItem(row({ aspect: "16:9", figures: [{ id: "f1", characterId: "char-secret" }] }), counts);
  const old = await toResultItem(row({ figures: [] }), counts);
  const junk = await toResultItem(row(null), counts);
  assert.equal(wide.aspect, 16 / 9);
  assert.equal(old.aspect, 0.75, "old rows without aspect");
  assert.equal(junk.aspect, 0.75);
  const text = JSON.stringify(wide);
  assert.ok(!text.includes(OWNER) && !text.includes("char-secret"));
  const keys = (value, found = new Set()) => {
    if (Array.isArray(value)) value.forEach((entry) => keys(entry, found));
    else if (value && typeof value === "object") for (const [key, inner] of Object.entries(value)) { found.add(key); keys(inner, found); }
    return found;
  };
  for (const key of ["user_id", "userId", "owner", "character_id"]) assert.ok(!keys(wide).has(key), key);
});
