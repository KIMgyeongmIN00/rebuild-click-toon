/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS loader isolates the route's network dependencies. */
// Photo-pose example retrieval in the reference-pose route (PHOTO_POSE_RAG). No network: OpenAI,
// Supabase and the ledger are stubs. Off must leave both model requests byte-for-byte as before:
// scripts/fixtures/reference-pose-prompts-off.json was captured from the route before this feature
// (UPDATE_REFERENCE_POSE_FIXTURE=1 rewrites it; do that only for an intended prompt change).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const path = require("node:path");
const ts = require("typescript");

const repo = path.resolve(__dirname, "..");
const fixture = path.join(__dirname, "fixtures/reference-pose-prompts-off.json");
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, filename);
const load = Module._load;
Module._load = function (name, parent, ...rest) {
  if (name.startsWith("@/") && !Object.hasOwn(overrides, name)) {
    const base = path.join(repo, name.slice(2));
    for (const candidate of [`${base}.ts`, `${base}.tsx`]) if (fs.existsSync(candidate)) return load.call(this, candidate, parent, ...rest);
  }
  if (Object.hasOwn(overrides, name)) return overrides[name];
  return load.call(this, name, parent, ...rest);
};

const VECTOR = Array.from({ length: 1536 }, (_, i) => (i === 0 ? 1 : 0));
let state;
function reset() {
  state = { responses: [], calls: [], aiCalls: [], embeddings: [], rpc: [], usage: [], logs: [], infos: [], matchRows: () => [], matchError: null, embedError: null, embedDelayMs: 0 };
}
reset();
console.info = (...args) => state.infos.push(args);

class MockAPIError extends Error {}
class FakeOpenAI {
  static APIError = MockAPIError;
  static APIConnectionError = class extends MockAPIError {};
  constructor() {
    this.responses = { create: async (input) => {
      state.calls.push(input);
      return { output_text: JSON.stringify(state.responses.shift()) };
    } };
    this.embeddings = { create: async (body, options) => {
      state.embeddings.push(body);
      if (state.embedDelayMs) {
        await new Promise((resolve, reject) => {
          const timer = setTimeout(resolve, state.embedDelayMs);
          options?.signal?.addEventListener("abort", () => { clearTimeout(timer); reject(Object.assign(new Error("aborted"), { name: "AbortError" })); });
        });
      }
      if (state.embedError) throw state.embedError;
      return { data: [{ embedding: VECTOR }], usage: { prompt_tokens: 40, total_tokens: 40 }, model: "text-embedding-3-small" };
    } };
  }
}

const sb = {
  rpc(name, args) {
    state.rpc.push([name, args]);
    const run = async () => {
      if (name === "reserve_reference_pose_analysis") return { error: null };
      if (name === "match_pose_examples") return state.matchError ? { data: null, error: state.matchError, status: 404 } : { data: state.matchRows(args), error: null };
      throw new Error(`unexpected rpc ${name}`);
    };
    const promise = run();
    return { abortSignal: () => promise, then: (resolve, reject) => promise.then(resolve, reject) };
  },
};

const overrides = {
  openai: Object.assign(FakeOpenAI, { default: FakeOpenAI }),
  "@/lib/server/ai-call-tracking": { trackOpenAICall: async (options, call) => { state.aiCalls.push(options); return call(); } },
  "@/lib/supabase/session": { getSessionUser: async () => ({ id: "owner-fixture", user_metadata: { agreements: { photo: true } } }) },
  "@/lib/supabase/server": { serverSupabase: () => sb },
  "@/lib/pose/reference-pose-usage": { recordReferencePoseUsage: async (row) => { state.usage.push(row); } },
  "@/lib/server/log": { logFailure: (scope, error, context) => { state.logs.push({ scope, error, context }); } },
};

const routePath = path.join(repo, "app/api/reference-pose/route.ts");
const route = require(routePath);
const { POSE_EXAMPLE_SEEDS } = require("../lib/pose/pose-example-seeds.ts");
const fixedText = () => require("../lib/pose/reference-pose-examples.ts").referencePoseExamplesText();

const observedPerson = (poseKey) => ({
  subjectLaterality: "subject faces the camera",
  joints: [{ id: "shoulder_r", visibility: "visible", screenDirection: "raised", bending: "bent" }],
  ...(poseKey ? { poseKey } : {}),
});
const estimatePerson = { limbs: [{ id: "shoulder_r", direction: [-1, 0.6, 0], confidence: 0.9 }], angles: [], placement: { support: "grounded", clearanceRatio: 0 }, screen: { centerX: 0.5, heightRatio: 0.9, headTop: [0.5, 0.05], head: [0.5, 0.1], pelvis: [0.5, 0.5], feet: [0.5, 0.95] }, facingDegrees: 0, depth: 0 };
const camera = { framing: "full_body", lens: "normal", azimuthDegrees: 0, elevationDegrees: 0, confidence: 0.8 };
const waveKey = {
  stance: "upright legs", torso: "upright", torsoTurn: "none", head: "level", headTurn: "unknown",
  leftArm: { upper: "down", elbow: "straight" }, rightArm: { upper: "raised to the side", elbow: "bent" },
  leftLeg: { thigh: "down", knee: "straight" }, rightLeg: { thigh: "down", knee: "straight" },
};
const seedRow = (key, similarity, extra = {}) => ({
  example_id: `00000000-0000-4000-8000-${String(POSE_EXAMPLE_SEEDS.findIndex((s) => s.key === key)).padStart(12, "0")}`,
  source_kind: "seed", seed_key: key, corpus: "shared", similarity,
  pose_json: POSE_EXAMPLE_SEEDS.find((s) => s.key === key).pose, ...extra,
});

function request() {
  const form = new FormData();
  form.set("image", new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], "photo.png", { type: "image/png" }));
  return new Request("http://localhost/api/reference-pose", { method: "POST", headers: { origin: "http://localhost", "content-length": "100" }, body: form });
}

async function analyze({ people = [observedPerson(waveKey)], estimate = [estimatePerson] } = {}) {
  state.responses.push({ view: "front view", people }, { camera, people: estimate });
  const response = await route.POST(request());
  return { status: response.status, body: await response.json() };
}

function withEnv(values, run) {
  const saved = Object.fromEntries(Object.keys(values).map((key) => [key, process.env[key]]));
  for (const [key, value] of Object.entries(values)) if (value === undefined) delete process.env[key]; else process.env[key] = value;
  const restore = () => { for (const [key, value] of Object.entries(saved)) if (value === undefined) delete process.env[key]; else process.env[key] = value; };
  return Promise.resolve().then(run).finally(restore);
}
const ENV = { OPENAI_API_KEY: "fixture-only", OPENAI_POSE_MODEL: undefined, NODE_ENV: "development" };
const promptOf = (call) => call.input[0].content[0].text;
const strip = (call) => ({ prompt: promptOf(call), format: call.text.format, model: call.model, reasoning: call.reasoning, store: call.store });

test("off: both model requests are byte-for-byte the pre-feature ones and nothing else is called", () => withEnv({ ...ENV, PHOTO_POSE_RAG: undefined }, async () => {
  reset();
  const result = await analyze({ people: [observedPerson()] });
  assert.equal(result.status, 200);
  const captured = { observe: strip(state.calls[0]), estimate: strip(state.calls[1]) };
  if (process.env.UPDATE_REFERENCE_POSE_FIXTURE === "1") {
    fs.mkdirSync(path.dirname(fixture), { recursive: true });
    fs.writeFileSync(fixture, `${JSON.stringify(captured, null, 2)}\n`);
  }
  assert.deepEqual(captured, JSON.parse(fs.readFileSync(fixture, "utf8")));
  assert.equal(state.embeddings.length, 0);
  assert.deepEqual(state.rpc.map(([name]) => name), ["reserve_reference_pose_analysis"]);
  assert.deepEqual(state.aiCalls.map((call) => call.operation), ["reference_pose_observe", "reference_pose_estimate"]);
  assert.equal(state.infos.length, 0);
  // Anything but exactly "true" is off.
  for (const value of ["1", "TRUE", "yes", " true"]) {
    reset();
    process.env.PHOTO_POSE_RAG = value;
    await analyze({ people: [observedPerson()] });
    assert.deepEqual(strip(state.calls[1]), captured.estimate, value);
    assert.equal(state.embeddings.length, 0, value);
  }
}));
