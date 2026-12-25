/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS loader isolates the route's network dependencies. */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const Module = require("node:module");
const ts = require("typescript");
// Real rig modules: the route's output is checked through the actual data map and solver.
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, filename);
const degrees = (joints) => Object.fromEntries(Object.entries(joints).map(([id, rotation]) => [id, rotation.map((value) => Math.round(value * 1800 / Math.PI) / 10 || 0)]));

// The model answers per person; these wrap one person in the response shapes.
const observe = (view, subjectLaterality, joints) => ({ view, people: [{ subjectLaterality, joints }] });
const screen = { centerX: 0.5, heightRatio: 0.9 };
const estimate = ({ camera, placement, angles = [], limbs = [] }) => ({ camera, people: [{ angles, limbs, placement, screen, facingDegrees: 0, depth: 0 }] });

test("route observes once, then estimates once, and omits non-visible joints", async () => {
  const calls = [];
  const usageRows = [];
  const aiCalls = [];
  const sdkOptions = [];
  const feedbackRows = [];
  let reservations = 0;
  const responses = [
    observe("front", "left is image right", [
      { id: "head", visibility: "visible", screenDirection: "up", bending: "straight" },
      { id: "knee_l", visibility: "cropped", screenDirection: "unknown", bending: "unknown" },
      { id: "shoulder_l", visibility: "visible", screenDirection: "down", bending: "straight" },
      { id: "elbow_l", visibility: "visible", screenDirection: "down", bending: "bent" },
    ]),
    estimate({ angles: [{ id: "head", degrees: [30, 0, 0], confidence: 0.9 }], limbs: [{ id: "knee_l", direction: [0, -1, -1], confidence: 0.9 }, { id: "shoulder_l", direction: [0, -1, 0], confidence: 0.9 }, { id: "elbow_l", direction: [0, 0, 1], confidence: 0.5 }], camera: { framing: "portrait", azimuthDegrees: 0, elevationDegrees: 0, confidence: 0.9 }, placement: { support: "airborne", clearanceRatio: 0.3 } }),
  ];
  class MockAPIError extends Error {
    constructor(status) {
      super("private provider message");
      this.status = status;
      this.headers = new Headers({ "retry-after-ms": "0" });
    }
  }
  const stubs = {
    "openai": { __esModule: true, default: class {
      static APIError = MockAPIError;
      static APIConnectionError = class extends MockAPIError {};
      constructor(options) { sdkOptions.push(options); }
      responses = { create: async (input) => {
        calls.push(input);
        const value = responses.shift();
        if (value instanceof Error) throw value;
        return { output_text: JSON.stringify(value) };
      } };
    } },
    "@/lib/server/ai-call-tracking": { trackOpenAICall: async (options, call) => { aiCalls.push(options); return call(); } },
    "@/lib/supabase/session": { getSessionUser: async () => ({ id: "test-user", user_metadata: { agreements: { age14: true, terms: true, privacy: true, photo: true } } }) },
    "@/lib/supabase/server": { serverSupabase: () => ({ rpc: async () => { reservations++; return { error: null }; } }) },
    "@/lib/pose/reference-pose-usage": { recordReferencePoseUsage: async (row) => { usageRows.push(row); } },
    "@/lib/providers/models": require("../lib/providers/models.ts"),
    "@/lib/legal/agreements": require("../lib/legal/agreements.ts"),
    "@/lib/pose/ultimate-rig": require("../lib/pose/ultimate-rig.ts"),
    "@/lib/pose/ultimate-rig-data-map": require("../lib/pose/ultimate-rig-data-map.ts"),
    "@/lib/pose/ultimate-rig-semantic-pose": require("../lib/pose/ultimate-rig-semantic-pose.ts"),
    "@/lib/pose/reference-camera": require("../lib/pose/reference-camera.ts"),
    "@/lib/pose/reference-pose-examples": { referencePoseExamplesText: () => "preset-examples" },
    "./observation": require("../app/api/reference-pose/observation.ts"),
    // Example retrieval is off here; scripts/test-photo-pose-rag-route.cjs covers it.
    "@/lib/rag/pose-example-summary": require("../lib/rag/pose-example-summary.ts"),
    "@/lib/rag/pose-example-search": { photoPoseRagEnabled: () => false, retrievePoseExamples: async () => { throw new Error("retrieval is off"); } },
    "@/lib/ui/friendly-error": require("../lib/ui/friendly-error.ts"),
    "@/lib/server/log": require("../lib/server/log.ts"),
    // bootstrap/0021: a successful analysis gets a feedback row; scripts/test-photo-pose-rag-route.cjs covers its values.
    "@/lib/ui/result-feedback": require("../lib/ui/result-feedback.ts"),
    "@/lib/server/result-feedback": { createPhotoPoseFeedback: async (...args) => { feedbackRows.push(args); return "f0000000-0000-4000-8000-000000000021"; } },
  };
  const routePath = require.resolve("../app/api/reference-pose/route.ts");
  const compiled = ts.transpileModule(readFileSync(routePath, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const mod = new Module(routePath, module);
  mod.filename = routePath;
  mod.paths = Module._nodeModulePaths(require("node:path").dirname(routePath));
  mod.require = (name) => Object.hasOwn(stubs, name) ? stubs[name] : module.require(name);
  mod._compile(compiled, routePath);
  const oldEnv = process.env.NODE_ENV;
  const oldKey = process.env.OPENAI_API_KEY;
  const oldModel = process.env.OPENAI_POSE_MODEL;
  process.env.NODE_ENV = "development";
  process.env.OPENAI_API_KEY = "mock-only";
  delete process.env.OPENAI_POSE_MODEL;
  try {
    const request = (pose) => {
      const form = new FormData();
      if (pose !== undefined) form.set("pose", pose);
      form.set("image", new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], "test.png", { type: "image/png" }));
      return new Request("http://localhost/api/reference-pose", { method: "POST", headers: { origin: "http://localhost", "content-length": "100" }, body: form });
    };
    const response = await mod.exports.POST(request());
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const highBody = await response.json();
    assert.equal(highBody.people.length, 1);
    assert.equal(response.headers.get("x-result-feedback-id"), "f0000000-0000-4000-8000-000000000021");
    assert.equal("feedbackId" in highBody, false);
    assert.deepEqual(feedbackRows, [["test-user", false, null]]);
    const high = highBody.people[0];
    // Neither confidence nor observed visibility filters the answer: the 0.5-confidence
    // forearm is applied. The shin is dropped only because its thigh was not reported.
    assert.deepEqual(degrees(high.pose.joints), { neck: [10, 0, 0], neck1: [10, 0, 0], head: [10, 0, 0], shoulder_l: [0, 0, -90], elbow_l: [0, -90, 0] });
    assert.equal("lowConfidence" in high, false);
    assert.match(calls[1].input[0].content[0].text, /infer its most plausible natural pose/);
    assert.doesNotMatch(calls[1].input[0].content[0].text, /Omit cropped|Return only body parts/);
    assert.deepEqual(high.placement, { support: "airborne", clearanceRatio: 0.3 });
    assert.equal(reservations, 1);
    assert.equal(calls.length, 2);
    assert.equal(sdkOptions[0].maxRetries, 0);
    assert.deepEqual(aiCalls.map((call) => call.operation), ["reference_pose_observe", "reference_pose_estimate"]);
    assert.match(aiCalls[0].traceId, /^[0-9a-f-]{36}$/);
    assert.equal(aiCalls[1].traceId, aiCalls[0].traceId);
    for (const [i, call] of aiCalls.entries()) {
      assert.equal(call.model, "gpt-6.1-terra");
      assert.deepEqual(call.input.texts, [calls[i].input[0].content[0].text]);
      assert.deepEqual(call.input.images, [{ role: "reference_photo", bytes: 8 }]);
    }
    assert.equal(usageRows.length, 1);
    assert.equal(usageRows[0].outcome, "ok");
    assert.equal(usageRows[0].model, "gpt-6.1-terra");
    for (const call of calls) {
      assert.equal(call.model, "gpt-6.1-terra");
      assert.equal(call.store, false);
      assert.equal(call.reasoning.effort, "low");
      assert.equal(call.text.format.strict, true);
    }
    assert.match(calls[1].input[0].content[0].text, /RIG DATA MAP clicktoon\.rig-data-map\/v1/);
    assert.match(calls[1].input[0].content[0].text, /preset-examples/);
    assert.match(calls[0].input[0].content[0].text, /"shoulder_l":"left upper arm/);
    assert.match(calls[1].input[0].content[0].text, /cropped/);
    assert.match(calls[1].input[0].content[0].text, /CAMERA GUIDE/);
    // Examples are words only: each call carries exactly one image, the user's.
    for (const call of calls) assert.deepEqual(call.input[0].content.map((part) => part.type), ["input_text", "input_image"]);
    assert.match(calls[0].input[0].content[1].image_url, /^data:image\/png;base64,/);

    const observation = observe("front", "unknown", [
      { id: "head", visibility: "visible", screenDirection: "up", bending: "straight" },
      { id: "knee_l", visibility: "occluded", screenDirection: "unknown", bending: "unknown" },
    ]);
    const camera = { framing: "portrait", azimuthDegrees: 0, elevationDegrees: 0, confidence: 0.5 };
    responses.push(observation, estimate({ angles: [{ id: "head", degrees: [0, 30, 0], confidence: 0.3 }], limbs: [{ id: "knee_l", direction: [0, -1, -1], confidence: 0.95 }], camera, placement: { support: "unknown", clearanceRatio: 0.4 } }));
    const lowResponse = await mod.exports.POST(request());
    assert.equal(lowResponse.status, 200);
    assert.equal(lowResponse.headers.get("cache-control"), "no-store");
    const low = (await lowResponse.json()).people[0];
    assert.deepEqual(low.placement, { support: "unknown", clearanceRatio: null });
    assert.deepEqual(degrees(low.pose.joints), { neck: [0, 10, 0], neck1: [0, 10, 0], head: [0, 10, 0] });

    // Nothing solvable (a shin without its thigh) leaves no joint to preview.
    responses.push(observation, estimate({ limbs: [{ id: "knee_l", direction: [0, -1, -1], confidence: 0.95 }], camera, placement: { support: "grounded", clearanceRatio: 0 } }));
    const rejected = await mod.exports.POST(request());
    assert.equal(rejected.status, 422);
    assert.equal(rejected.headers.get("cache-control"), "no-store");

    // Limbs are figure-frame directions, so they are solved against the pose being edited:
    // with the torso already leaning 40 degrees to the subject's left, a straight-down arm needs less shoulder rotation.
    const lean = -10 * Math.PI / 180;
    const current = { rigVersion: "ultimate-bony/v1", rotationSpace: "bone-local-xyz-radians", joints: { spine: [0, 0, lean], spine1: [0, 0, lean], spine2: [0, 0, lean], chest: [0, 0, lean] } };
    responses.push(observe("front", "unknown", [{ id: "shoulder_l", visibility: "visible", screenDirection: "down", bending: "straight" }]),
      estimate({ limbs: [{ id: "shoulder_l", direction: [0, -1, 0], confidence: 0.9 }], camera, placement: { support: "grounded", clearanceRatio: 0 } }));
    const leaning = (await (await mod.exports.POST(request(JSON.stringify(current)))).json()).people[0];
    assert.deepEqual(degrees(leaning.pose.joints), { shoulder_l: [0, 0, -50] });
    assert.equal((await mod.exports.POST(request("{not json"))).status, 400);
    assert.equal((await mod.exports.POST(request(JSON.stringify({ ...current, rigVersion: "skinned-v3" })))).status, 400);

    for (const [input, expected] of [
      [{ support: "grounded", clearanceRatio: 0.5 }, { support: "grounded", clearanceRatio: 0 }],
      [{ support: "airborne", clearanceRatio: 5 }, { support: "airborne", clearanceRatio: 1 }],
      [{ support: "airborne", clearanceRatio: -0.5 }, { support: "unknown", clearanceRatio: null }],
      [{ support: "airborne", clearanceRatio: null }, { support: "unknown", clearanceRatio: null }],
    ]) {
      responses.push(observation, estimate({ angles: [{ id: "head", degrees: [0, 0, 0], confidence: 0.9 }], camera, placement: input }));
      const res = await mod.exports.POST(request());
      assert.equal(res.status, 200);
      assert.deepEqual((await res.json()).people[0].placement, expected);
    }

    // Two people come back left to right with their screen layout and facing;
    // a person with nothing solvable is dropped and the first person's facing is pinned to 0.
    const head = (deg) => [{ id: "head", degrees: [deg, 0, 0], confidence: 0.9 }];
    responses.push({ view: "side", people: [{ subjectLaterality: "a", joints: [] }, { subjectLaterality: "b", joints: [] }] },
      { camera, people: [
        { angles: head(20), limbs: [], placement: { support: "grounded", clearanceRatio: 0 }, screen: { centerX: 0.8, heightRatio: 0.7 }, facingDegrees: 190, depth: 0.3 },
        { angles: head(-20), limbs: [], placement: { support: "grounded", clearanceRatio: 0 }, screen: { centerX: 1.4, heightRatio: 0.01 }, facingDegrees: 190, depth: 0.3 },
      ] });
    const pair = await (await mod.exports.POST(request())).json();
    assert.deepEqual(pair.people.map((person) => person.screen), [{ centerX: 0.8, heightRatio: 0.7 }, { centerX: 1, heightRatio: 0.05 }]);
    assert.deepEqual(pair.people.map((person) => person.facingDegrees), [0, -170]);
    // Person 1 is the depth reference; others keep theirs, clamped.
    assert.deepEqual(pair.people.map((person) => person.depth), [0, 0.3]);
    assert.match(calls.at(-1).input[0].content[0].text, /depth: how far this person stands behind person 1/);
    responses.push({ view: "side", people: [{ subjectLaterality: "a", joints: [] }, { subjectLaterality: "b", joints: [] }] },
      { camera, people: [
        { angles: [], limbs: [{ id: "knee_l", direction: [0, -1, 0], confidence: 1 }], placement: { support: "grounded", clearanceRatio: 0 }, screen: { centerX: 0.2, heightRatio: 0.7 }, facingDegrees: 0, depth: 0.3 },
        { angles: head(10), limbs: [], placement: { support: "grounded", clearanceRatio: 0 }, screen: { centerX: 0.7, heightRatio: 0.7 }, facingDegrees: 30, depth: 0.3 },
      ] });
    const single = await (await mod.exports.POST(request())).json();
    assert.equal(single.people.length, 1);
    assert.equal(single.people[0].facingDegrees, 30);
    assert.match(calls.at(-1).input[0].content[0].text, /exactly 2 people/);

    // A back view: the facing lives in camera.azimuthDegrees, so a pelvis turn
    // (which would cancel it) is dropped; pitch and lean stay. Screen anchors and
    // the lens reach the client, clamped; a malformed anchor is left out.
    const backCamera = { framing: "full_body", lens: "wide", azimuthDegrees: 180, elevationDegrees: 0, confidence: 0.7 };
    responses.push(observation, { camera: backCamera, people: [{ angles: [{ id: "root", degrees: [10, 180, 5], confidence: 0.6 }], limbs: [], placement: { support: "grounded", clearanceRatio: 0 }, screen: { centerX: 0.5, heightRatio: 0.95, head: [0.5, -9], pelvis: [0.5], feet: [0.5, 2.4] }, facingDegrees: 0, depth: 0 }] });
    const backView = await (await mod.exports.POST(request())).json();
    assert.deepEqual(backView.camera, backCamera);
    // Lean's rig axis runs opposite to its semantic sign (ANGLE_CONTROLS "lean", -1).
    assert.deepEqual(degrees(backView.people[0].pose.joints), { root: [10, 0, -5] });
    assert.deepEqual(backView.people[0].screen, { centerX: 0.5, heightRatio: 0.95, head: [0.5, -4], feet: [0.5, 2.4] });
    assert.match(calls.at(-1).input[0].content[0].text, /screen\.headTop, screen\.head, screen\.pelvis and screen\.feet/);
    assert.deepEqual(calls.at(-1).text.format.schema.properties.camera.required, ["framing", "lens", "azimuthDegrees", "elevationDegrees", "confidence"]);

    // No person in the photo stops after the first call.
    const before = calls.length;
    responses.push({ view: "landscape", people: [] });
    const nobody = await mod.exports.POST(request());
    assert.equal(nobody.status, 422);
    assert.equal(calls.length, before + 1);
    assert.equal(aiCalls.at(-1).operation, "reference_pose_observe");
    assert.notEqual(aiCalls.at(-1).traceId, aiCalls.at(-2).traceId);

    // Each physical retry shares the trace with the original two-stage analysis.
    const beforeRetry = aiCalls.length;
    responses.push(new MockAPIError(429), observation,
      estimate({ angles: head(10), camera, placement: { support: "grounded", clearanceRatio: 0 } }));
    assert.equal((await mod.exports.POST(request())).status, 200);
    const retryCalls = aiCalls.slice(beforeRetry);
    assert.deepEqual(retryCalls.map((call) => call.operation), ["reference_pose_observe", "reference_pose_observe", "reference_pose_estimate"]);
    assert.equal(new Set(retryCalls.map((call) => call.traceId)).size, 1);

    // Production stores model metadata through the DB tracker and does not duplicate it in console logs.
    process.env.NODE_ENV = "production";
    const logged = [];
    const info = console.info;
    console.info = (line) => logged.push(String(line));
    try {
      responses.push(observation, estimate({ angles: [{ id: "head", degrees: [30, 0, 0], confidence: 0.9 }], camera, placement: { support: "grounded", clearanceRatio: 0 } }));
      const res = await mod.exports.POST(request());
      assert.equal(res.status, 200);
      assert.equal(logged.length, 0);
    } finally { console.info = info; }
    const crossSite = new Request("http://localhost/api/reference-pose", { method: "POST", headers: { origin: "https://evil.example", "content-length": "100" }, body: new FormData() });
    assert.equal((await mod.exports.POST(crossSite)).status, 403);
  } finally {
    if (oldEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = oldEnv;
    if (oldKey === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = oldKey;
    if (oldModel === undefined) delete process.env.OPENAI_POSE_MODEL; else process.env.OPENAI_POSE_MODEL = oldModel;
  }
});
