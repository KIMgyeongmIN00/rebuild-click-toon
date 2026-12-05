/* eslint-disable @typescript-eslint/no-require-imports */
// QA-08: the leave-page guard is on only while a generation request has no
// job id yet, and comes off when the request ends.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const ts = require("typescript");

process.chdir(path.resolve(__dirname, ".."));
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(
  fs.readFileSync(filename, "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } },
).outputText, filename);

const { attachUnloadGuard, preventUnload } = require("../lib/ui/unload-guard.ts");

// Node has no BeforeUnloadEvent; its Event.returnValue is a read-only boolean.
class BeforeUnload extends Event { returnValue = undefined; }
const unload = () => new BeforeUnload("beforeunload", { cancelable: true });

test("an attached guard asks before leaving, and a detached one does not", () => {
  const target = new EventTarget();
  const detach = attachUnloadGuard(target);
  const asked = unload();
  target.dispatchEvent(asked);
  assert.equal(asked.defaultPrevented, true);
  assert.equal(asked.returnValue, "");

  detach();
  const free = unload();
  target.dispatchEvent(free);
  assert.equal(free.defaultPrevented, false);
});

test("preventUnload sets both the standard and the legacy signal", () => {
  const event = unload();
  preventUnload(event);
  assert.equal(event.defaultPrevented, true);
  assert.equal(event.returnValue, "");
});

test("the workshop guards only the request window, and the provider stores the job id at once", () => {
  const page = fs.readFileSync("app/(app)/workshop/page.tsx", "utf8");
  assert.match(page, /useUnloadGuard\(requesting\)/);
  const provider = fs.readFileSync("components/generation-provider.tsx", "utf8");
  const start = provider.slice(provider.indexOf("const start = useCallback"));
  assert.ok(start.indexOf("writeStored(tracked)") > -1 && start.indexOf("writeStored(tracked)") < start.indexOf("setActive(tracked)"),
    "the job id is stored before the guard can drop");
});
