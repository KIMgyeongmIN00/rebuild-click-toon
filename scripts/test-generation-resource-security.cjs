/* eslint-disable @typescript-eslint/no-require-imports */
// In-memory services exercise the real handlers; no network or database writes.
const { test, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

let user, rows, files, serial, rpcError, lookupError, removeError, removeThrows, queueError, beforeDelete;
let uploads, removals, dispatches, rpcCalls, logs;
const db = {
  from(table) {
    const filters = [];
    let deleting = false;
    const execute = () => {
      if (table === "characters") return { data: [{ id: "character", owner: "owner", ref_path: "refs/front.png" }] };
      if (lookupError && !deleting) return { error: lookupError };
      if (deleting && beforeDelete) { beforeDelete(); beforeDelete = null; }
      const match = [...rows.values()].find((row) => filters.every((filter) => filter(row)));
      if (deleting && match) rows.delete(match.id);
      return { data: match ?? null, error: null };
    };
    const query = {
      select() { return this; },
      is() { return this; },
      eq(key, value) { filters.push((row) => row[key] === value); return this; },
      in(key, values) { filters.push((row) => values.includes(row[key])); return this; },
      delete() { deleting = true; return this; },
      async single() { return execute(); },
      async maybeSingle() { return execute(); },
      then(resolve, reject) { return Promise.resolve(execute()).then(resolve, reject); },
    };
    return query;
  },
  storage: { from: () => ({
    async upload(file) { uploads.push(file); files.add(file); return {}; },
    async remove(paths) {
      removals.push(...paths);
      if (removeThrows) throw removeThrows;
      if (removeError) return { error: removeError };
      paths.forEach((file) => files.delete(file));
      return {};
    },
  }) },
  async rpc(name, args) {
    rpcCalls.push({ name, args });
    if (rpcError) return { error: rpcError };
    let row = [...rows.values()].find((row) => row.owner === args.p_owner && row.idempotency_key === args.p_idempotency_key);
    if (!row) {
      row = { id: `generation-${rows.size}`, owner: args.p_owner, idempotency_key: args.p_idempotency_key,
        render_path: args.p_render_path, result_path: null, status: "queued" };
      rows.set(row.id, row);
    }
    return { data: row.id };
  },
};
const queue = { enqueue: async (job) => { dispatches.push(job); if (queueError) throw queueError; } };
const mocks = {
  "next/server": { NextResponse: { json: (body, init) => ({ body, status: init?.status ?? 200 }) }, after: () => {} },
  "@/lib/analytics/server": { trackServer: () => {} },
  nanoid: { nanoid: () => `unique-${++serial}` },
  "@/lib/supabase/server": { serverSupabase: () => db, RESULT_BUCKET: "results" },
  "@/lib/storage/images": {
    uploadImage: (bucket, ...args) => db.storage.from(bucket).upload(...args),
    removeImages: (bucket, paths) => db.storage.from(bucket).remove(paths),
  },
  "@/lib/supabase/session": { getSessionUser: async () => user && { user_metadata: { agreements: { age14: true, terms: true, privacy: true } }, ...user } },
  "@/lib/server/result-images": { resultThumbPath: (owner, id) => `${owner}/${id}.thumb.webp` },
  "@/lib/providers": { adapters: { openai: {} } },
  "@/lib/providers/types": { GENERATION_PROVIDER: "openai", isActiveProvider: (value) => value === "openai" },
  "@/types/pose": { MAX_FIGURES: 2, figureLayoutSchema: require("zod").z.any(), parsePoseState: (pose) => pose },
  "@/lib/generation/figures": { characterIdsFromPose: () => ["character"], unassignedFigureIds: () => [] },
  "@/lib/utils": { dataUrlToBuffer: () => ({ buffer: Buffer.from("image"), mime: "image/png" }) },
  "@/lib/jobs/qstash": { qstashConfigured: () => true, makeQstashQueue: () => queue },
  "@/lib/jobs/demo": { demoQueue: queue },
  // Mirrors lib/jobs/dispatch.ts (tested in test-job-dispatch.cjs): a refused publish fails the job.
  "@/lib/jobs/dispatch": { dispatchGeneration: async (q, generationId) => {
    try { await q.enqueue({ generationId }); return true; } catch { rows.get(generationId).status = "failed"; return false; }
  } },
  "@/lib/demo": { isDemoMode: async () => false },
};
function load(file) {
  const sandbox = { exports: {} };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname, "..", file), "utf8"), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
  } }).outputText, sandbox);
  return sandbox.exports;
}
function handler(file) {
  const sandbox = { exports: {}, process: { env: {} }, console: { error: (...args) => logs.push(args) },
    require: (name) => name in mocks ? mocks[name]
      : name === "@/lib/legal/agreements" ? load("lib/legal/agreements.ts")
      : name === "@/lib/ui/friendly-error" ? load("lib/ui/friendly-error.ts")
      : name === "@/lib/characters/concept-job" ? { isPendingRef: (ref) => ref.endsWith("/pending") }
      : name === "@/lib/server/work-genre" ? { followSourceSchema: { safeParse: () => ({ success: false }) }, recordFollow: async () => {} }
      : name === "@/lib/server/character-access" ? { sharedCharacters: async () => [] }
      : name === "@/lib/generation/drawing-style" ? { drawingStylePaths: async () => null }
      : name === "@/lib/server/log" ? { logFailure: (scope, error) => logs.push([`[${scope}]`, error]) }
      : require(name) };
  const source = fs.readFileSync(path.join(__dirname, "..", file), "utf8");
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
  } }).outputText, sandbox);
  return sandbox.exports;
}
const { POST } = handler("app/api/generate/route.ts");
const { DELETE } = handler("app/api/generations/[id]/route.ts");
const generate = (key = "same-key") => POST({ json: async () => ({ provider: "openai",
  pose: { figures: [{ id: "f1", characterId: "character" }] },
  poseRenderDataUrl: "data:image/png;base64,eA==", idempotencyKey: key,
}), nextUrl: { origin: "https://example.invalid" } });
const remove = (id = "existing") => DELETE({}, { params: Promise.resolve({ id }) });
const seed = (status, owner = "owner") => rows.set("existing", { id: "existing", owner, status, result_path: "result.png" });
beforeEach(() => {
  user = { id: "owner" }; rows = new Map(); files = new Set(); serial = 0;
  rpcError = lookupError = removeError = removeThrows = queueError = beforeDelete = null;
  uploads = []; removals = []; dispatches = []; rpcCalls = []; logs = [];
});

test("sequential duplicate requests retain only the canonical render", async () => {
  for (let i = 0; i < 3; i++) assert.equal((await generate()).status, 202);
  assert.equal(rows.size, 1);
  assert.deepEqual([...files], [rows.values().next().value.render_path]);
  assert.equal(removals.length, 2);
});
test("concurrent duplicates remove only their own unused uploads", async () => {
  const responses = await Promise.all([generate(), generate(), generate()]);
  assert.ok(responses.every((response) => response.status === 202));
  assert.equal(rows.size, 1);
  assert.equal(uploads.length, 3);
  const canonical = rows.values().next().value.render_path;
  assert.deepEqual([...files], [canonical]);
  assert.ok(!removals.includes(canonical));
});
test("hourly and active-slot rejections keep their status and clean only rejected uploads", async () => {
  for (const [message, status] of [["HOURLY_GENERATION_LIMIT", 429], ["GENERATION_IN_PROGRESS", 409]]) {
    rpcError = { message };
    const response = await generate(message);
    assert.equal(response.status, status);
    assert.equal(response.body.code, message);
    assert.equal(files.size, 0);
  }
  assert.equal(dispatches.length, 0);
});
test("explicit idempotency rejections do not leave unused uploads", async () => {
  for (const message of ["IDEMPOTENCY_KEY_CONFLICT", "IDEMPOTENCY_TARGET_DELETED"]) {
    rpcError = { message };
    await generate();
    assert.equal(files.size, 0);
  }
});
test("explicit ownership rejection cleans only this request's unused upload", async () => {
  files.add("another-generation-render.png");
  rpcError = { message: "INVALID_CHARACTER_OWNER" };
  assert.equal((await generate()).status, 500);
  assert.deepEqual([...files], ["another-generation-render.png"]);
  assert.equal(removals.length, 1);
  assert.equal(rows.size, 0);
  assert.equal(dispatches.length, 0);
});
test("ambiguous RPC or lookup failures preserve uploads rather than deleting committed inputs", async () => {
  rpcError = { message: "connection interrupted" };
  assert.equal((await generate()).status, 500);
  assert.equal(files.size, 1);
  assert.equal(removals.length, 0);
  rpcError = null; lookupError = { message: "lookup interrupted" };
  assert.equal((await generate()).status, 500);
  assert.equal(files.size, 2);
  assert.equal(removals.length, 0);
});
for (const failure of ["returned", "thrown"]) {
  test(`duplicate cleanup ${failure} failure is logged without blocking the same-key resend`, async () => {
    queueError = new Error("dispatch unavailable");
    const refused = await generate();
    assert.equal(refused.status, 503);
    assert.equal(refused.body.code, "GENERATION_UNAVAILABLE");
    // The job nobody will run is failed at once, so it does not block the member.
    assert.equal(rows.values().next().value.status, "failed");
    const canonical = rows.values().next().value.render_path;
    queueError = null;
    const error = new Error("storage unavailable");
    if (failure === "returned") removeError = error;
    else removeThrows = error;
    const response = await generate();
    assert.equal(response.status, 202);
    assert.equal(response.body.generationId, rows.values().next().value.id);
    assert.equal(dispatches.length, 2);
    assert.equal(rows.size, 1);
    assert.ok(files.has(canonical));
    assert.ok(!removals.includes(canonical));
    assert.ok(logs.some(([message, logged]) => message === "[generate cleanup]" && logged === error));
  });
}
test("queued and processing generations cannot be deleted or lose result files", async () => {
  for (const status of ["queued", "processing"]) {
    seed(status);
    assert.equal((await remove()).status, 409);
    assert.ok(rows.has("existing"));
    assert.equal(removals.length, 0);
  }
});
test("delete checks status atomically even if a row becomes active at the write boundary", async () => {
  seed("done");
  beforeDelete = () => { rows.get("existing").status = "processing"; };
  assert.equal((await remove()).status, 409);
  assert.ok(rows.has("existing"));
  assert.equal(removals.length, 0);
});
test("terminal results remain deletable and concurrent deletes remove files only once", async () => {
  for (const status of ["done", "failed"]) {
    seed(status);
    const responses = await Promise.all([remove(), remove()]);
    assert.deepEqual(responses.map((response) => response.status).sort(), [200, 404]);
    assert.ok(!rows.has("existing"));
  }
  // Each committed delete removes the result and its list thumbnail, once.
  assert.equal(removals.length, 4);
  assert.equal(removals.filter((file) => file.endsWith(".thumb.webp")).length, 2);
});
for (const failure of ["returned", "thrown"]) {
  test(`result cleanup ${failure} failure is logged after the committed deletion`, async () => {
    seed("done"); files.add("result.png");
    const error = new Error("result storage unavailable");
    if (failure === "returned") removeError = error;
    else removeThrows = error;
    assert.equal((await remove()).status, 200);
    assert.ok(!rows.has("existing"));
    assert.ok(files.has("result.png"));
    assert.ok(logs.some(([message, logged]) => message === "[generations/:id cleanup]" && logged === error));
  });
}
test("unauthenticated and cross-owner deletes cannot touch rows or files", async () => {
  seed("done", "another-owner");
  assert.equal((await remove()).status, 404);
  user = null;
  assert.equal((await remove()).status, 401);
  assert.ok(rows.has("existing"));
  assert.equal(removals.length, 0);
});
