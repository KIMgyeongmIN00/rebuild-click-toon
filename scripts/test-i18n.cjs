/* eslint-disable @typescript-eslint/no-require-imports */
// The language pack: which language a visit gets, how a sentence is looked up, and whether every
// sentence of the screens has an English and a Japanese one. node --test scripts/test-i18n.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, filename);

const root = path.join(__dirname, "..");
const Module = require("node:module"), resolve = Module._resolveFilename;
Module._resolveFilename = (request, ...rest) => resolve(request.startsWith("@/") ? path.join(root, `${request.slice(2)}.ts`) : request, ...rest);
const { localeFromHeader, localeOf } = require("../lib/i18n/locale.ts");
const { translator } = require("../lib/i18n/translate.ts");
const en = require("../lib/i18n/messages/en.json"), ja = require("../lib/i18n/messages/ja.json");
const policyEn = require("../lib/i18n/messages/policy.en.json"), policyJa = require("../lib/i18n/messages/policy.ja.json");
const HANGUL = /[가-힣]/;

test("the first visit follows the browser: Korean, English, Japanese; English for any other language, Korean when none is named", () => {
  assert.equal(localeFromHeader("en-US,en;q=0.9,ko;q=0.8"), "en");
  assert.equal(localeFromHeader("ja,en;q=0.5"), "ja");
  assert.equal(localeFromHeader("ko-KR,ko;q=0.9,en;q=0.8"), "ko");
  for (const other of ["fr-FR,fr;q=0.9", "zh-CN,zh;q=0.9", "de", "fr,*;q=0.5", "fr,ko;q=0"]) assert.equal(localeFromHeader(other), "en", other);
  for (const none of ["", "*", null, undefined]) assert.equal(localeFromHeader(none), "ko");
  assert.equal(localeFromHeader("fr-FR,fr;q=0.9,ko;q=0.5"), "ko");
  assert.equal(localeOf("ja"), "ja");
  for (const wrong of ["fr", "", undefined, 3, "__proto__"]) assert.equal(localeOf(wrong), null);
});

test("a sentence is looked up as it is, by its numbers, then part by part; a missing one stays Korean", () => {
  const t = translator("en", { "저장": "Save", "{0}회 남음": "{0} left", "컬러": "Color", "{1}개 중 {0}개": "{0} of {1}" });
  assert.equal(t("저장"), "Save");
  assert.equal(t("{0}회 남음", 3), "3 left");
  assert.equal(t("12회 남음"), "12 left");
  assert.equal(t("컬러 · 3회 남음"), "Color · 3 left");
  assert.equal(t("{1}개 중 {0}개", 2, 5), "2 of 5");
  assert.equal(t("없는 문장 {0}", "가"), "없는 문장 가");
  assert.equal(t("컬러 · 내 제목"), "컬러 · 내 제목", "a member's own words are never half translated");
  assert.equal(t(null), "");
  assert.equal(t("toString"), "toString");
});

const POLICY = [...["terms", "privacy", "refund", "cookies", "photo"].map((name) => `app/(app)/policy/${name}/page.tsx`), "components/legal/policy-document.tsx"];

/** Every `t("…")` of the screens, and every Korean text of the shared lists that screens show through t. */
function texts() {
  const found = new Map();
  const lists = ["lib/characters/creation.ts", "lib/characters/examples.ts", "lib/ui/friendly-error.ts", "lib/ui/generation-confirm.ts", "lib/ui/result-feedback.ts", "lib/ui/service-survey.ts",
    "lib/pose/paint-styles.ts", "lib/pose/ultimate-rig-presets.ts", "lib/pose/ultimate-rig.ts", "lib/pose/ultimate-rig-controls-map.ts", "lib/feed/genres.ts", "lib/legal/agreements.ts", "lib/payments/monthly-plans.ts", "lib/home/example-feed.ts", "lib/distortion.ts",
    "components/pose-editor/presets.ts", "components/pose-editor/duo-presets.ts"];
  const walk = (dir) => fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((entry) => entry.isDirectory() ? walk(`${dir}/${entry.name}`) : /\.tsx?$/.test(entry.name) ? [`${dir}/${entry.name}`] : []);
  // Not on any screen of the service: the search kept for later and a developers' page.
  const unused = ["components/home/scene-search.tsx", "components/pose-editor/ultimate-rig-lab.tsx"];
  for (const file of new Set([...walk("app"), ...walk("components"), ...lists])) {
    // The policies have files of their own; see the next test.
    if (unused.includes(file) || POLICY.includes(file)) continue;
    const source = ts.createSourceFile(file, fs.readFileSync(path.join(root, file), "utf8"), ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    (function visit(node) {
      const called = ts.isCallExpression(node) && node.expression.getText() === "t" && node.arguments[0];
      if (called && ts.isStringLiteral(called)) found.set(called.text, file);
      if (lists.includes(file) && !(ts.isPropertyAssignment(node.parent ?? {}) && node.parent.name === node) && !ts.isTypeNode(node.parent ?? {})) {
        if ((ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) && HANGUL.test(node.text)) found.set(node.text, file);
        if (ts.isTemplateExpression(node)) { const text = node.templateSpans.reduce((all, span, i) => `${all}{${i}}${span.literal.text}`, node.head.text); if (HANGUL.test(text)) found.set(text, file); }
      }
      ts.forEachChild(node, visit);
    })(source);
  }
  return found;
}

test("every sentence has an English and a Japanese one", () => {
  // Particles and word endings that only the Korean sentence uses.
  const koreanOnly = new Set(["을", "를"]);
  const missing = [...texts()].filter(([text]) => HANGUL.test(text) && !koreanOnly.has(text) && !(Object.hasOwn(en, text) && Object.hasOwn(ja, text)));
  assert.deepEqual(missing, []);
  assert.deepEqual(Object.keys(en).sort(), Object.keys(ja).sort());
});

test("the price of a picture, put together in lib/quota.ts, is found by its numbers", () => {
  const { priceNote } = require("../lib/quota.ts");
  for (const [locale, messages] of [["en", en], ["ja", ja]]) {
    const text = translator(locale, messages)(priceNote({ cost: 25, conceptCost: 10 }));
    assert.ok(!HANGUL.test(text) && text.includes("25") && text.includes("10"), text);
  }
});

test("every sentence of the policies has an English and a Japanese one, and nothing is left over", () => {
  const found = new Set([require("../lib/legal/business.ts").POLICY_EFFECTIVE_DATE, "대표"]);
  for (const file of POLICY) {
    const source = ts.createSourceFile(file, fs.readFileSync(path.join(root, file), "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    (function visit(node) {
      // Search engines read the Korean page.
      if (ts.isVariableDeclaration(node) && node.name.getText() === "metadata") return;
      if ((ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) && HANGUL.test(node.text)) found.add(node.text);
      assert.ok(!((ts.isTemplateExpression(node) || ts.isJsxText(node)) && HANGUL.test(node.getText())), `${file}: ${node.getText()}`);
      ts.forEachChild(node, visit);
    })(source);
  }
  for (const messages of [policyEn, policyJa]) assert.deepEqual(Object.keys(messages).sort(), [...found].sort());
});

test("translations keep the values and leave no Korean behind", () => {
  const values = (text) => [...new Set(text.match(/\{\d\}/g) ?? [])].sort();
  for (const [name, messages] of Object.entries({ en, ja, policyEn, policyJa })) for (const [text, translated] of Object.entries(messages)) {
    assert.ok(translated, `${name}: ${text}`);
    // "탈퇴" is what a member types to confirm; the server compares it.
    assert.ok(!HANGUL.test(translated.replaceAll("탈퇴", "")), `${name}: ${translated}`);
    // The second value of these two is the Korean particle.
    const wanted = values(text.startsWith("{0}{1} 이 위치에") || text.startsWith("{0}{1} 내 캐릭터에") ? text.replace("{1}", "") : text);
    assert.deepEqual(values(translated), wanted, `${name}: ${text}`);
  }
});

test("screens show toasts through lib/ui/toast, so they are translated", () => {
  const walk = (dir) => fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((entry) => entry.isDirectory() ? walk(`${dir}/${entry.name}`) : [`${dir}/${entry.name}`]);
  const direct = [...walk("app"), ...walk("components")].filter((file) => /\.tsx?$/.test(file) && /import \{ toast \} from "sonner"/.test(fs.readFileSync(path.join(root, file), "utf8")));
  assert.deepEqual(direct.filter((file) => !/admin/.test(file)), []);
});
