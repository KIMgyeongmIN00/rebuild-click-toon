/* eslint-disable @typescript-eslint/no-require-imports */
// Sign-in and sign-out heard from another tab. Runs the real modules with a fake Supabase and window.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { test } = require("node:test");
const ts = require("typescript");

const compile = (file) => ts.transpileModule(fs.readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
const PATHS = compile("lib/supabase/public-paths.ts");
const TAB = compile("lib/supabase/tab-session.ts");
const SYNC = compile("components/session-sync.tsx");
const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

/** One tab at `url`. `session` is the shared cookie, `user` what the server answers. */
function openTab(url, { session = null, user = null } = {}) {
  const { pathname, search } = new URL(url, "http://localhost");
  const moves = [];
  const listeners = [];
  const state = { session, user };
  const window = { location: { pathname, search, replace: (to) => moves.push(to) } };
  const emit = (event, value) => listeners.forEach((listener) => listener(event, value));
  const auth = {
    onAuthStateChange: (listener) => { listeners.push(listener); return { data: { subscription: { unsubscribe() {} } } }; },
    getSession: async () => ({ data: { session: state.session } }),
    getUser: async () => ({ data: { user: state.user } }),
    signOut: async () => { await null; emit("SIGNED_OUT", null); return { error: null }; },
  };
  const react = { useEffect: (run) => { run(); }, useRef: (current) => ({ current }) };
  const run = (code, modules) => { const exports = {}; new Function("exports", "require", "window", code)(exports, (name) => modules[name], window); return exports; };
  const browser = { browserSupabase: () => ({ auth }) };
  const tab = run(TAB, { react, "@/lib/supabase/browser": browser });
  const paths = run(PATHS, {});
  const { SessionSync } = run(SYNC, { react, "@/lib/supabase/browser": browser, "@/lib/supabase/public-paths": paths, "@/lib/supabase/tab-session": tab });
  return { ...tab, SessionSync, emit, moves, state, onAuth: (listener) => listeners.push(listener) };
}

test("a sign-out elsewhere moves only the pages that need an account", async () => {
  for (const [url, expected] of [
    ["/me", ["/login?next=%2Fme"]], ["/gallery?tab=liked", ["/login?next=%2Fgallery%3Ftab%3Dliked"]],
    ["/auth/consent?next=%2Fme", ["/login"]],
    ["/", []], ["/workshop?id=1", []], ["/characters/new", []], ["/pricing", []], ["/login", []],
  ]) {
    const tab = openTab(url);
    tab.SessionSync();
    tab.emit("SIGNED_OUT", null);
    await settle();
    assert.deepEqual(tab.moves, expected, url);
  }
});

test("the tab that signs out goes where it chose, and is the only one that counts it", async () => {
  const here = openTab("/me");
  const other = openTab("/workshop");
  const counted = [];
  for (const [name, tab] of [["here", here], ["other", other]]) {
    tab.SessionSync();
    tab.onAuth((event) => { if (event === "SIGNED_OUT" && tab.isSigningOutHere()) counted.push(name); });
  }
  await here.signOutHere();
  other.emit("SIGNED_OUT", null);
  await settle();
  assert.deepEqual(here.moves, []);
  assert.deepEqual(counted, ["here"]);
  assert.equal(here.isSigningOutHere(), false);
});

test("a tab stays when the account is signed in again before it moves", async () => {
  const tab = openTab("/me", { session: { user: { id: "a" } } });
  tab.SessionSync();
  tab.emit("SIGNED_OUT", null);
  await settle();
  assert.deepEqual(tab.moves, []);
});

test("an open login page follows a sign-in elsewhere, unless it is signing in itself", async () => {
  const signedIn = { user: { id: "a" } };
  const follow = openTab("/login?next=%2Fgallery", { user: signedIn.user });
  follow.useFollowSignIn("/gallery", false);
  follow.emit("INITIAL_SESSION", null);
  await settle();
  assert.deepEqual(follow.moves, []);
  follow.emit("SIGNED_IN", signedIn);
  await settle();
  assert.deepEqual(follow.moves, ["/gallery"]);

  const busy = openTab("/login", { user: signedIn.user });
  busy.useFollowSignIn("/", true);
  busy.emit("SIGNED_IN", signedIn);
  await settle();
  assert.deepEqual(busy.moves, []);
});

test("a stored session the server refuses does not bounce between login and the page", async () => {
  const tab = openTab("/login?next=%2Fme", { user: null });
  tab.useFollowSignIn("/me", false);
  tab.emit("SIGNED_IN", { user: { id: "deleted" } });
  await settle();
  assert.deepEqual(tab.moves, []);
});

test("every sign-out button uses the helper", () => {
  for (const file of ["app/(app)/me/page.tsx", "components/profile-menu.tsx", "components/account/delete-account.tsx", "app/auth/consent/page.tsx"]) {
    const source = fs.readFileSync(file, "utf8");
    assert.match(source, /signOutHere\(\)/, file);
    assert.doesNotMatch(source, /auth\.signOut\(/, file);
  }
});
