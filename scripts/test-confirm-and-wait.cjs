/* eslint-disable @typescript-eslint/no-require-imports */
// Confirmation before generating or analyzing a photo, and the wait screens
// that no longer have a cancel button: node --test scripts/test-confirm-and-wait.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const { test } = require("node:test");
const ts = require("typescript");

process.chdir(path.resolve(__dirname, ".."));
const compile = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
  fileName: filename,
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
}).outputText, filename);
require.extensions[".ts"] = compile;
require.extensions[".tsx"] = compile;
const resolve = Module._resolveFilename;
Module._resolveFilename = function (name, ...args) {
  return resolve.call(this, name.startsWith("@/") ? path.resolve(name.slice(2)) : name, ...args);
};

// Just enough of React to run one component and its hooks without a DOM.
let current = null;
const changed = (a, b) => !a || !b || a.length !== b.length || a.some((value, i) => !Object.is(value, b[i]));
const memo = (make, deps) => {
  const i = current.index++;
  if (!current.slots[i] || changed(current.slots[i].deps, deps)) current.slots[i] = { deps, value: make() };
  return current.slots[i].value;
};
const React = {
  useState(initial) {
    const host = current, i = host.index++;
    if (!(i in host.slots)) host.slots[i] = { value: typeof initial === "function" ? initial() : initial };
    return [host.slots[i].value, (next) => {
      const value = typeof next === "function" ? next(host.slots[i].value) : next;
      if (!Object.is(value, host.slots[i].value)) { host.slots[i].value = value; host.dirty = true; }
    }];
  },
  useRef: (initial) => memo(() => ({ current: initial }), []),
  useCallback: (fn, deps) => memo(() => fn, deps),
  useId: () => "id",
  useEffect(effect, deps) {
    const i = current.index++, slot = current.slots[i];
    if (slot && !changed(slot.deps, deps)) return;
    current.effects.push(() => { slot?.cleanup?.(); current.slots[i] = { deps, cleanup: effect() }; });
  },
};
function mount(Component, props) {
  const host = { slots: [], effects: [], dirty: true, tree: null };
  const flush = async () => {
    for (let turn = 0; turn < 20; turn++) {
      while (host.dirty) {
        host.dirty = false; host.index = 0; host.effects = []; current = host;
        host.tree = Component(props);
        for (const run of host.effects) run();
      }
      await new Promise(setImmediate);
    }
  };
  return { host, flush };
}
const nodes = (node) => Array.isArray(node) ? node.flatMap(nodes)
  : node && typeof node === "object" ? [node, ...nodes(node.props?.children)] : [];

const BusyOverlay = () => null;
const Button = () => null;
const calls = { fetch: [], consentSaved: 0 };
let consented = true;
const element = (type, props) => ({ type, props });
const stubs = {
  "react/jsx-runtime": { jsx: element, jsxs: element, Fragment: "fragment" },
  react: React,
  "@/lib/i18n/client": { useT: () => require("../lib/i18n/translate.ts").translator("ko", {}) },
  "next/link": () => null,
  "next/dynamic": () => () => null,
  "lucide-react": { ImagePlus: () => null },
  "@/components/ui/button": { Button },
  "./hourly-usage": { HourlyUsage: () => null },
  "./photo-pose-review": { PhotoPoseReview: () => null },
  "./busy-overlay": { BusyOverlay },
  "@/lib/pose/photo-scene": { parsePhotoAnalysis: (data) => data },
  "@/lib/legal/agreements": { hasPhotoConsent: () => consented },
  "@/lib/ui/use-dialog-focus": { useDialogFocus() {} },
  "@/lib/supabase/browser": { browserSupabase: () => ({ auth: {
    getUser: async () => ({ data: { user: { user_metadata: {} } } }),
    updateUser: async () => { calls.consentSaved += 1; return {}; },
    refreshSession: async () => ({}),
  } }) },
};
const load = Module._load;
Module._load = function (name, ...args) {
  return Object.hasOwn(stubs, name) ? stubs[name] : load.call(this, name, ...args);
};

const { FRIENDLY, FriendlyError } = require("../lib/ui/friendly-error.ts");
const { withTimeout } = require("../lib/ui/with-timeout.ts");
const { generationConfirm } = require("../lib/ui/generation-confirm.ts");
const { PhotoPoseFlow } = require("../components/pose-editor/photo-pose-flow.tsx");

globalThis.window = Object.assign(new EventTarget(), { localStorage: { getItem: () => "1", setItem() {} } });
globalThis.createImageBitmap = async () => ({ width: 100, height: 200, close() {} });
globalThis.document = { createElement: () => ({ getContext: () => ({ fillRect() {}, drawImage() {} }), toBlob: (done) => done(new Blob(["x"])) }) };

const photo = () => new File([new Uint8Array([0xff, 0xd8, 0xff, 0x00])], "a.jpg", { type: "image/jpeg" });

async function openFlow(t, { consent = true, respond } = {}) {
  // Keeps the analysis deadline from holding the test process open.
  t.mock.timers.enable({ apis: ["setTimeout"] });
  consented = consent;
  calls.fetch = [];
  calls.consentSaved = 0;
  t.mock.method(globalThis, "fetch", async (url, init) => { calls.fetch.push({ url, init }); return respond ? respond() : new Promise(() => {}); });
  const flow = mount(PhotoPoseFlow, { authenticated: true, userId: "u", characters: [], currentCharacterIds: [], request: { id: "r", file: photo() }, onApply: () => true });
  await flow.flush();
  const find = (predicate) => nodes(flow.host.tree).find(predicate);
  return {
    flush: flow.flush,
    analyzeButton: () => find((node) => node.props?.children === "이 사진으로 분석하기"),
    question: () => find((node) => node.type?.name === "ConfirmDialog"),
    wait: () => find((node) => node.type === BusyOverlay),
    consentBox: () => find((node) => node.type === "input" && node.props.type === "checkbox"),
  };
}

test("a photo is analyzed only after the question, and declining sends and saves nothing", async (t) => {
  const flow = await openFlow(t, { consent: false });
  flow.consentBox().props.onChange({ target: { checked: true } });
  await flow.flush();
  flow.analyzeButton().props.onClick();
  await flow.flush();
  assert.equal(flow.question().props.title, "사진을 분석하시겠습니까?");
  assert.equal(calls.fetch.length, 0);
  flow.question().props.onCancel();
  await flow.flush();
  assert.equal(flow.question(), undefined);
  assert.equal(flow.wait(), undefined);
  assert.deepEqual([calls.fetch.length, calls.consentSaved], [0, 0]);
});

test("repeated presses and confirmations start one analysis, with no cancel button on the wait screen", async (t) => {
  const flow = await openFlow(t);
  const button = flow.analyzeButton();
  button.props.onClick();
  button.props.onClick();
  await flow.flush();
  const question = flow.question();
  question.props.onConfirm();
  question.props.onConfirm();
  await flow.flush();
  button.props.onClick();
  await flow.flush();
  assert.equal(calls.fetch.length, 1);
  assert.equal(flow.question(), undefined);
  assert.equal(flow.wait().props.actions, undefined);
  assert.equal(flow.wait().props.finish, null);
  window.dispatchEvent(Object.assign(new Event("keydown"), { key: "Escape" }));
  await flow.flush();
  assert.ok(flow.wait(), "Escape does not cancel behind the wait screen");
});

test("an analysis that never answers ends with a message and a way out", async (t) => {
  const flow = await openFlow(t);
  flow.analyzeButton().props.onClick();
  await flow.flush();
  flow.question().props.onConfirm();
  await flow.flush();
  t.mock.timers.tick(120_000);
  await flow.flush();
  assert.equal(calls.fetch[0].init.signal.aborted, true);
  const finish = flow.wait().props.finish;
  assert.deepEqual([finish.tone, finish.message], ["failed", FRIENDLY.poseTimedOut]);
  finish.action.props.onClick();
  await flow.flush();
  assert.equal(flow.wait(), undefined);
});

test("withTimeout passes answers and errors through, and gives up on silence", async () => {
  assert.equal(await withTimeout(1000, "late", async () => 7), 7);
  await assert.rejects(withTimeout(1000, "late", async () => { throw new TypeError("offline"); }), TypeError);
  let signal;
  await assert.rejects(withTimeout(5, "late", (given) => { signal = given; return new Promise(() => {}); }),
    (error) => error instanceof FriendlyError && error.message === "late");
  assert.equal(signal.aborted, true);
});

test("one question covers generating and the figures outside the frame", () => {
  assert.deepEqual(generationConfirm([], 2), { title: "이미지를 생성하시겠습니까?", confirmLabel: "생성하기" });
  const outside = generationConfirm([1], 2);
  assert.equal(outside.title, "이미지를 생성하시겠습니까?");
  assert.match(outside.description, /^2번 인물이 출력 프레임 밖에/);
  assert.match(generationConfirm([0], 1).description, /^인물이 출력 프레임 밖에/);
});

test("the workshop asks once, before the request, and its requests have a deadline", () => {
  const page = fs.readFileSync("app/(app)/workshop/page.tsx", "utf8");
  const request = page.slice(page.indexOf("async function requestGeneration"), page.indexOf("async function retryQuality"));
  assert.equal(request.match(/await confirm\(/g).length, 1);
  assert.ok(request.indexOf("await confirm(") < request.indexOf("setRequesting(true)"));
  assert.ok(request.indexOf("setRequesting(true)") < request.indexOf('fetch("/api/generate"'));
  assert.match(request, /withTimeout\(REQUEST_TIMEOUT_MS[\s\S]*fetch\("\/api\/generate"[\s\S]*signal,/);
  // The resume window already asked; every other path asks here.
  assert.deepEqual(page.match(/generate\(\{ confirmed: true \}\)/g).length, 1);
});
