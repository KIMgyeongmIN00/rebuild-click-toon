// Paid one-shot image model comparison on one recorded A/B case (default back_full,
// mode full). Rebuilds the worker request (buildPromptFigures → openai adapter) and
// reuses the validated sceneAnalysis from the A/B runs.jsonl instead of calling the
// analysis model again. The image model comes from OPENAI_IMAGE_MODEL (set it on the
// command line; the adapter reads it at import).
//
//   OPENAI_IMAGE_MODEL=<id> node scripts/pre-analysis-ab/model-compare.mjs <abDir> <outDir> [--case back_full] [--max-images 4] [--size WxH]
//
// PAID: one gpt-image call per invocation (more only on retries). --max-images counts
// every image HTTP attempt recorded in <outDir>/results.jsonl plus this one's and blocks
// any request past it. --size forces a fallback output size (used only if the workshop
// size was rejected). Reads OPENAI_API_KEY from <repo>/.env.local; never prints it.
import { experimentAudit } from "./audit.mjs";
import { createRequire } from "node:module";
import { readFileSync, appendFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const [abDir, outDir] = args;
if (!abDir || !outDir) throw new Error("usage: model-compare.mjs <abDir> <outDir> [--case id] [--max-images N] [--size WxH]");
const CASE = flag("case", "back_full");
const MAX_IMAGES = Number(flag("max-images", "4"));
const FORCE_SIZE = flag("size", null);
const KRW_PER_USD = 1450; // assumption, not from the repo
// Standard (non-Batch) rates, USD per 1M tokens, read 2026-12-06 from the model pages.
const RATES = { textIn: 5, imageIn: 8, imageOut: 30 };

for (const line of readFileSync(path.join(repo, ".env.local"), "utf8").split("\n")) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}

mkdirSync(outDir, { recursive: true });
const resultsPath = path.join(outDir, "results.jsonl");
const earlier = existsSync(resultsPath)
  ? readFileSync(resultsPath, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).reduce((n, r) => n + r.calls.length, 0)
  : 0;

const calls = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (!url.includes("api.openai.com")) return realFetch(input, init);
  if (url.includes("/images/") && earlier + calls.length + 1 > MAX_IMAGES) throw new Error(`image budget cap ${MAX_IMAGES} reached; request blocked`);
  const call = { url: new URL(url).pathname, startedAt: new Date().toISOString(), status: null, headers: {}, wallMs: null, usage: null, error: null };
  calls.push(call);
  const t = performance.now();
  const response = await realFetch(input, init);
  call.status = response.status;
  call.headers = Object.fromEntries(response.headers.entries());
  call.done = response.clone().text().then((text) => {
    call.wallMs = Math.round(performance.now() - t);
    try {
      const body = JSON.parse(text);
      call.usage = body.usage ?? null;
      if (body.error) call.error = JSON.stringify(body.error);
      for (const key of ["size", "quality", "output_format", "background"]) if (body[key] !== undefined) (call.responseFields ??= {})[key] = body[key];
    } catch {
      call.bodyNotJson = text.slice(0, 300);
    }
  });
  return response;
};

const { createJiti } = createRequire(path.join(repo, "package.json"))("jiti");
const jiti = createJiti(path.join(repo, "x.js"), { alias: { "@": repo } });
const writeEvent = await experimentAudit(jiti);
const { openaiAdapter, pickPoseOpenAISize } = await jiti.import("@/lib/providers/openai");
const { IMAGE_MODEL_DEFAULT } = await jiti.import("@/lib/providers/models");
const IMAGE_MODEL = process.env.OPENAI_IMAGE_MODEL ?? IMAGE_MODEL_DEFAULT;
const { buildPromptFigures, characterIdsFromPose } = await jiti.import("@/lib/generation/figures");
const P = await jiti.import("@/types/pose");
const { characterMetaSchema } = await jiti.import("@/types/character");
const { PAINT_STYLES } = await jiti.import("@/lib/pose/paint-styles");
const { z } = await jiti.import("zod");

const sha = (buf) => crypto.createHash("sha256").update(buf).digest("hex");
const pngSize = (buf) => (buf.slice(1, 4).toString() === "PNG" ? { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) } : null);

// Same character as the A/B run (scripts/pre-analysis-ab/run.mjs).
const characterImage = path.join(repo, "docs/rebuild/features/generation/verification/2026-11-28-styles/00-input-character.jpeg");
const character = {
  name: "카일",
  meta: characterMetaSchema.parse({ mainConcept: "밝고 장난기 많은 대학생.", outfit: "네이비 후드 집업, 흰 티셔츠, 베이지 카고 바지, 흰 운동화.", gender: "male", tags: ["예시"] }),
  image: { buffer: readFileSync(characterImage), mime: "image/jpeg" },
};

const baseline = readFileSync(path.join(abDir, "runs.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l))
  .find((r) => r.caseId === CASE && r.mode === "full" && !r.error);
if (!baseline?.analysis?.validated) throw new Error(`no successful full run with a validated analysis for ${CASE}`);

const jsonBuf = readFileSync(path.join(abDir, "fixtures", `${CASE}.json`));
const pngBuf = readFileSync(path.join(abDir, "fixtures", `${CASE}.png`));
const fixture = JSON.parse(jsonBuf);
const pose = P.parsePoseState(fixture.request.pose);
const layout = z.array(P.figureLayoutSchema).optional().parse(fixture.request.layout) ?? null;
const extraPrompt = typeof fixture.request.extraPrompt === "string" && fixture.request.extraPrompt.trim() ? fixture.request.extraPrompt : undefined;
const ids = characterIdsFromPose(pose);
const characters = ids.map(() => character);
const figures = buildPromptFigures(pose, ids, layout);
const stylePath = pose.style ? PAINT_STYLES[pose.style].reference : null;
const styleImage = stylePath ? { buffer: readFileSync(path.join(repo, "public", stylePath)), mime: "image/jpeg" } : undefined;
const aspect = pose.aspect ?? "3:4";
const dims = P.CANVAS_SIZES[aspect] ?? P.CANVAS_SIZES["3:4"];
const size = FORCE_SIZE ? (() => { const [w, h] = FORCE_SIZE.split("x").map(Number); return { w, h, aspect }; })() : { w: dims.w, h: dims.h, aspect };

const traceId = crypto.randomUUID();
const entry = {
  traceId,
  runId: `${CASE}__${IMAGE_MODEL}__${Date.now().toString(36)}`, startedAt: new Date().toISOString(), endedAt: null,
  gitSha: execFileSync("git", ["rev-parse", "HEAD"], { cwd: repo }).toString().trim(),
  model: IMAGE_MODEL, caseId: CASE, quality: "high", style: pose.style ?? null, background: pose.background ?? null,
  inputs: {
    fixturePngSha256: sha(pngBuf), fixtureJsonSha256: sha(jsonBuf), characterImageSha256: sha(character.image.buffer),
    styleImage: stylePath ? { path: `public${stylePath}`, sha256: sha(styleImage.buffer) } : null,
    sceneAnalysisFrom: { runId: baseline.runId, sha256: sha(Buffer.from(JSON.stringify(baseline.analysis.validated))) },
  },
  requestedSize: pickPoseOpenAISize(size, IMAGE_MODEL), forcedFallbackSize: FORCE_SIZE,
  prompt: null, output: null, usage: null, cost: null, requestId: null, latencyMs: null, calls: [], error: null,
};

const t = performance.now();
try {
  const result = await openaiAdapter.generate({
    characters, figures, poseRenderImage: { buffer: pngBuf, mime: "image/png" }, styleImage, pose,
    sceneAnalysis: baseline.analysis.validated, sceneFacing: null, extraPrompt, size, traceId, writeEvent,
  });
  entry.latencyMs = Math.round(performance.now() - t);
  entry.requestId = result.requestId ?? null;
  entry.prompt = { chars: result.prompt.length, sha256: sha(Buffer.from(result.prompt)), sameAsBaseline: sha(Buffer.from(result.prompt)) === baseline.prompt.sha256 };
  const safe = IMAGE_MODEL.replace(/[^a-z0-9.-]/gi, "_");
  const pngPath = path.join(outDir, `${CASE}__${safe}.png`);
  writeFileSync(pngPath, result.buffer);
  const jpgPath = path.join(outDir, `${CASE}__${safe}.jpg`);
  execFileSync("sips", ["-s", "format", "jpeg", "-s", "formatOptions", "85", pngPath, "--out", jpgPath], { stdio: "ignore" });
  const dimsOut = pngSize(result.buffer);
  entry.output = { sha256: sha(result.buffer), bytes: result.buffer.length, width: dimsOut?.width ?? null, height: dimsOut?.height ?? null, png: path.basename(pngPath), jpg: path.basename(jpgPath) };
} catch (error) {
  entry.latencyMs = Math.round(performance.now() - t);
  entry.error = String(error?.message ?? error).slice(0, 1500);
}
await Promise.all(calls.map((c) => c.done));
entry.calls = calls.map((c) => ({
  url: c.url, startedAt: c.startedAt, status: c.status, wallMs: c.wallMs, requestId: c.headers["x-request-id"] ?? null,
  processingMs: c.headers["openai-processing-ms"] ? Number(c.headers["openai-processing-ms"]) : null,
  usage: c.usage, responseFields: c.responseFields ?? null, error: c.error,
}));
const ok = entry.calls.filter((c) => c.status === 200).at(-1);
if (ok?.usage) {
  const u = ok.usage;
  const d = u.input_tokens_details ?? {};
  const o = u.output_tokens_details ?? {};
  entry.usage = { textIn: d.text_tokens ?? null, imageIn: d.image_tokens ?? null, imageOut: o.image_tokens ?? u.output_tokens ?? null, textOut: o.text_tokens ?? null, total: u.total_tokens ?? null };
  const usd = ((entry.usage.textIn ?? 0) * RATES.textIn + (entry.usage.imageIn ?? 0) * RATES.imageIn + (entry.usage.imageOut ?? 0) * RATES.imageOut) / 1e6;
  entry.cost = { rates: RATES, ratesNote: "standard, non-Batch, USD per 1M tokens", usd: Number(usd.toFixed(6)), krwPerUsd: KRW_PER_USD, krw: Math.round(usd * KRW_PER_USD) };
}
entry.endedAt = new Date().toISOString();
appendFileSync(resultsPath, `${JSON.stringify(entry)}\n`);
console.log(entry.runId, entry.error ? `ERROR ${entry.error}` : `ok ${entry.output.width}x${entry.output.height} ${entry.latencyMs}ms $${entry.cost?.usd}`, `image attempts this run: ${calls.length}`);
