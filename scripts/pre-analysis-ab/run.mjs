// Paid A/B run of the pre-generation analysis modes (off | facing | full) on
// recorded workshop fixtures (capture.cjs). Same code path as the worker
// (lib/generation/run.ts): buildPromptFigures → runPreAnalysis → openai adapter
// (buildPrompt inside). Each run appends one JSON line to <outDir>/runs.jsonl.
//
//   node scripts/pre-analysis-ab/run.mjs <outDir> [--modes off,facing,full] [--max-images N] [--concurrency 3] [caseId...]
//
// PAID: every run calls gpt-image-2 (high) once, full also calls the analysis
// model once. Ask the user first. Reads OPENAI_API_KEY (and optional model
// envs) from <repo>/.env.local; never prints them. --max-images (default 30)
// counts every image HTTP attempt, retries included, across this and earlier
// runs in runs.jsonl, and refuses to start a run that could exceed it.
import { experimentAudit } from "./audit.mjs";
import { createRequire } from "node:module";
import { readFileSync, writeFileSync, appendFileSync, existsSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const outDir = args[0];
if (!outDir || outDir.startsWith("--")) throw new Error("usage: run.mjs <outDir> [--modes off,facing,full] [--max-images N] [--concurrency N] [caseId...]");
const MODES = flag("modes", "off,facing,full").split(",");
const MAX_IMAGES = Number(flag("max-images", "30"));
const CONCURRENCY = Number(flag("concurrency", "3"));
const valueFlags = new Set(["--modes", "--max-images", "--concurrency"]);
const only = args.slice(1).filter((a, i, all) => !a.startsWith("--") && !valueFlags.has(all[i - 1]));
// Assumed exchange rate for the KRW column (not from the repo; override with AB_KRW_PER_USD).
const KRW_PER_USD = Number(process.env.AB_KRW_PER_USD || 1450);

for (const line of readFileSync(path.join(repo, ".env.local"), "utf8").split("\n")) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}

// ── Every OpenAI HTTP call, with headers, status, timing and raw usage ──
const calls = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (!url.includes("api.openai.com")) return realFetch(input, init);
  const call = { url: new URL(url).pathname, method: init?.method ?? "GET", startedAt: new Date().toISOString(), tag: currentTag(), status: null, headers: {}, wallMs: null, usage: null, error: null };
  calls.push(call);
  const t = performance.now();
  try {
    const response = await realFetch(input, init);
    call.status = response.status;
    call.headers = Object.fromEntries(response.headers.entries());
    const clone = response.clone();
    clone.text().then((text) => {
      call.wallMs = Math.round(performance.now() - t);
      try {
        const body = JSON.parse(text);
        call.usage = body.usage ?? null;
        call.responseId = body.id ?? null;
        call.responseModel = body.model ?? null;
        if (body.error) call.error = JSON.stringify(body.error).slice(0, 500);
        if (Array.isArray(body.data)) call.outputMeta = body.data.map((d) => ({ revised_prompt: d.revised_prompt ?? null, b64Bytes: d.b64_json?.length ?? 0 }));
        for (const key of ["size", "quality", "output_format", "background"]) if (body[key] !== undefined) (call.responseFields ??= {})[key] = body[key];
      } catch {
        call.bodyNotJson = text.slice(0, 300);
      }
    }).catch((e) => { call.error = String(e?.message ?? e); });
    return response;
  } catch (error) {
    call.wallMs = Math.round(performance.now() - t);
    call.error = String(error?.message ?? error).slice(0, 500);
    throw error;
  }
};
// Runs execute concurrently; AsyncLocalStorage tags each call with its run.
const { AsyncLocalStorage } = await import("node:async_hooks");
const als = new AsyncLocalStorage();
function currentTag() { return als.getStore() ?? null; }

const { createJiti } = createRequire(path.join(repo, "package.json"))("jiti");
const jiti = createJiti(path.join(repo, "x.js"), { alias: { "@": repo } });
const writeEvent = await experimentAudit(jiti);
const { openaiAdapter, pickPoseOpenAISize } = await jiti.import("@/lib/providers/openai");
const { IMAGE_MODEL_DEFAULT } = await jiti.import("@/lib/providers/models");
const { buildPromptFigures, characterIdsFromPose } = await jiti.import("@/lib/generation/figures");
const P = await jiti.import("@/types/pose");
const { runPreAnalysis, openAIAnalysisCall, preAnalysisModel, ANALYSIS_INSTRUCTIONS } = await jiti.import("@/lib/generation/pre-analysis");
const { characterMetaSchema } = await jiti.import("@/types/character");
const { estimateKnownCostUsd, RATE_VERSION } = await jiti.import("@/lib/generation/estimated-cost");
const { PAINT_STYLES } = await jiti.import("@/lib/pose/paint-styles");
const { z } = await jiti.import("zod");

// Official standard rates read on 2026-12-06 from developers.openai.com/api/docs/pricing (USD / 1M tokens).
const IMAGE_RATES = { textIn: 5, imageIn: 8, imageOut: 30 };
const OFFICIAL = {
  "gpt-image-2": IMAGE_RATES,
  "gpt-image-2.6-sunburst": IMAGE_RATES,
  "gpt-image-2.6-flare": IMAGE_RATES,
  "gpt-6.1-terra": { in: 1, cached: 0.05, out: 5 },
  "gpt-6.1-sol": { in: 2, cached: 0.1, out: 10 },
};

const sha = (buf) => crypto.createHash("sha256").update(buf).digest("hex");
const gitSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: repo }).toString().trim();
const gitDirty = execFileSync("git", ["status", "--porcelain", "--", "lib", "types"], { cwd: repo }).toString().trim().length > 0;
const IMAGE_MODEL = process.env.OPENAI_IMAGE_MODEL ?? IMAGE_MODEL_DEFAULT;

const character = {
  name: "카일",
  meta: characterMetaSchema.parse({ mainConcept: "밝고 장난기 많은 대학생.", outfit: "네이비 후드 집업, 흰 티셔츠, 베이지 카고 바지, 흰 운동화.", gender: "male", tags: ["예시"] }),
  image: { buffer: readFileSync(path.join(repo, "docs/rebuild/features/generation/verification/2026-11-28-styles/00-input-character.jpeg")), mime: "image/jpeg" },
};

function pngSize(buf) {
  if (buf.slice(1, 4).toString() !== "PNG") return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

const RATE_HEADER = /^(x-ratelimit-|openai-processing-ms|openai-version|openai-organization|openai-project|x-request-id|retry-after|cf-ray|date|x-envoy-upstream-service-time)/;
const pickHeaders = (h) => Object.fromEntries(Object.entries(h).filter(([k]) => RATE_HEADER.test(k)).filter(([k]) => k !== "openai-organization" && k !== "openai-project"));

function imageCost(usage) {
  if (!usage) return { repoTableUsd: null, officialUsd: null };
  const d = usage.input_tokens_details ?? {};
  const o = usage.output_tokens_details ?? {};
  const repoTableUsd = estimateKnownCostUsd(IMAGE_MODEL, {
    inputTextTokens: d.text_tokens ?? null, inputImageTokens: d.image_tokens ?? null,
    outputTextTokens: o.text_tokens ?? null, outputImageTokens: o.image_tokens ?? usage.output_tokens ?? null, totalTokens: usage.total_tokens ?? null,
  });
  const r = OFFICIAL[IMAGE_MODEL];
  const officialUsd = r ? ((d.text_tokens ?? 0) * r.textIn + (d.image_tokens ?? 0) * r.imageIn + (o.image_tokens ?? usage.output_tokens ?? 0) * r.imageOut) / 1e6 : null;
  return { repoTableUsd, officialUsd };
}

function analysisCost(model, usage) {
  if (!usage) return { repoTableUsd: null, officialUsd: null };
  const r = OFFICIAL[model];
  const cached = usage.input_tokens_details?.cached_tokens ?? 0;
  // Reasoning tokens are billed as output tokens and are already inside output_tokens.
  const officialUsd = r ? ((usage.input_tokens - cached) * r.in + cached * r.cached + usage.output_tokens * r.out) / 1e6 : null;
  return { repoTableUsd: null, officialUsd };
}

// Image HTTP attempts recorded by earlier invocations (read once) plus this one's.
const earlierImageAttempts = existsSync(path.join(outDir, "runs.jsonl"))
  ? readFileSync(path.join(outDir, "runs.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).reduce((n, r) => n + r.calls.filter((c) => c.kind === "image").length, 0)
  : 0;
const imageAttempts = () => earlierImageAttempts + calls.filter((c) => c.url.includes("/images/")).length;

async function runOne(fixtureId, mode) {
  const runId = `${fixtureId}__${mode}__${Date.now().toString(36)}`;
  return als.run(runId, async () => {
    const traceId = crypto.randomUUID();
    const jsonBuf = readFileSync(path.join(outDir, "fixtures", `${fixtureId}.json`));
    const pngBuf = readFileSync(path.join(outDir, "fixtures", `${fixtureId}.png`));
    const fixture = JSON.parse(jsonBuf);
    // Exactly what app/api/generate stores and the worker reads back.
    const pose = P.parsePoseState(fixture.request.pose);
    const layout = z.array(P.figureLayoutSchema).optional().parse(fixture.request.layout) ?? null;
    const extraPrompt = typeof fixture.request.extraPrompt === "string" && fixture.request.extraPrompt.trim() ? fixture.request.extraPrompt : undefined;
    const ids = characterIdsFromPose(pose);
    const characters = ids.map(() => character);
    const figures = buildPromptFigures(pose, ids, layout);
    const poseRenderImage = { buffer: pngBuf, mime: "image/png" };
    const stylePath = pose.style ? PAINT_STYLES[pose.style].reference : null;
    const styleImage = stylePath ? { buffer: readFileSync(path.join(repo, "public", stylePath)), mime: "image/jpeg" } : undefined;
    const aspect = pose.aspect ?? "3:4";
    const dims = P.CANVAS_SIZES[aspect] ?? P.CANVAS_SIZES["3:4"];
    const entry = {
      runId, traceId, startedAt: new Date().toISOString(), endedAt: null, gitSha, gitDirty, mode, caseId: fixtureId, caseLabel: fixture.label,
      fixture: { pngSha256: sha(pngBuf), jsonSha256: sha(jsonBuf), pngBytes: pngBuf.length, pngSize: pngSize(pngBuf), expect: fixture.expect, serverFacing: fixture.serverFacing },
      aspect, requestedSize: pickPoseOpenAISize({ w: dims.w, h: dims.h }, IMAGE_MODEL), canvas: dims,
      models: { image: IMAGE_MODEL, analysis: mode === "full" ? preAnalysisModel() : null },
      quality: "high", style: pose.style ?? null, background: pose.background ?? null, renderMode: pose.renderMode,
      figureCount: pose.figures.length, characterCount: characters.length, styleImage: stylePath ? { path: `public${stylePath}`, sha256: sha(styleImage.buffer) } : null,
      prompt: null, analysis: null, facingBlock: null, preAnalysisRecord: null, calls: [], cost: null, output: null, error: null,
    };
    const started = performance.now();
    try {
      let analysisRequest = null;
      let analysisOutput = null;
      const analysed = await runPreAnalysis(
        { pose, figures, characterNames: characters.map((c) => c.name), poseRenderImage, extraPrompt },
        {
          mode, traceId, writeEvent,
          call: async (req) => {
            analysisRequest = req;
            const answer = await openAIAnalysisCall(req);
            analysisOutput = answer.outputText;
            return answer;
          },
        },
      );
      entry.preAnalysisRecord = analysed.record;
      entry.facingBlock = analysed.facing;
      if (mode === "full") {
        entry.analysis = {
          request: analysisRequest ? {
            model: analysisRequest.model, instructionsChars: analysisRequest.instructions.length, textChars: analysisRequest.text.length,
            image: { mime: analysisRequest.image.mime, bytes: analysisRequest.image.buffer.length, sha256: sha(analysisRequest.image.buffer), detail: "high" },
            reasoningEffort: "low", timeoutMs: 20000, text: analysisRequest.text,
          } : null,
          instructionsSha256: sha(Buffer.from(ANALYSIS_INSTRUCTIONS)),
          rawOutput: analysisOutput ? (() => { try { return JSON.parse(analysisOutput); } catch { return analysisOutput; } })() : null,
          validated: analysed.analysis,
          overrides: analysed.record.overrides,
          outcome: analysed.record.outcome,
          fallbackReason: analysed.record.reason ?? null,
          durationMs: analysed.record.durationMs,
        };
      }
      const t = performance.now();
      const result = await openaiAdapter.generate({
        characters, figures, poseRenderImage, styleImage, pose,
        sceneAnalysis: analysed.analysis, sceneFacing: analysed.facing, extraPrompt,
        size: { w: dims.w, h: dims.h, aspect }, traceId, writeEvent,
      });
      entry.imageWallMs = Math.round(performance.now() - t);
      entry.prompt = { text: result.prompt, chars: result.prompt.length, sha256: sha(Buffer.from(result.prompt)), inputTextTokensReported: result.usage?.inputTextTokens ?? null };
      entry.imageRequestId = result.requestId ?? null;
      const size = pngSize(result.buffer);
      const base = `${fixtureId}__${mode}`;
      // Full-size PNGs stay outside the repo (AB_ORIGINALS, default the OS temp folder); the jpg is kept.
      const pngPath = path.join(process.env.AB_ORIGINALS || path.join(os.tmpdir(), "pre-analysis-ab-originals"), `${base}.png`);
      mkdirSync(path.dirname(pngPath), { recursive: true });
      writeFileSync(pngPath, result.buffer);
      const jpgPath = path.join(outDir, `${base}.jpg`);
      execFileSync("sips", ["-s", "format", "jpeg", "-s", "formatOptions", "85", pngPath, "--out", jpgPath], { stdio: "ignore" });
      entry.output = {
        mime: result.mime, format: "png", bytes: result.buffer.length, sha256: sha(result.buffer), width: size?.width ?? null, height: size?.height ?? null,
        jpg: { file: `${base}.jpg`, bytes: readFileSync(jpgPath).length, quality: 85 },
      };
    } catch (error) {
      entry.error = String(error?.message ?? error).slice(0, 1000);
    }
    entry.totalWallMs = Math.round(performance.now() - started);
    entry.endedAt = new Date().toISOString();
    // Let response-body readers finish before the calls are copied.
    await new Promise((r) => setTimeout(r, 300));
    const mine = calls.filter((c) => c.tag === runId);
    const attempt = { image: 0, analysis: 0 };
    entry.calls = mine.map((c) => {
      const kind = c.url.includes("/images/") ? "image" : c.url.includes("/responses") ? "analysis" : "other";
      attempt[kind] = (attempt[kind] ?? 0) + 1;
      return {
        kind, attempt: attempt[kind], url: c.url, method: c.method, startedAt: c.startedAt, status: c.status, wallMs: c.wallMs,
        requestId: c.headers["x-request-id"] ?? null, responseId: c.responseId ?? null, responseModel: c.responseModel ?? null,
        processingMs: c.headers["openai-processing-ms"] ? Number(c.headers["openai-processing-ms"]) : null,
        headers: pickHeaders(c.headers), usage: c.usage, responseFields: c.responseFields ?? null, outputMeta: c.outputMeta ?? null, error: c.error,
      };
    });
    entry.retries = { image: Math.max(0, attempt.image - 1), analysis: Math.max(0, attempt.analysis - 1) };
    const img = entry.calls.filter((c) => c.kind === "image" && c.status === 200).at(-1);
    const ana = entry.calls.filter((c) => c.kind === "analysis" && c.status === 200).at(-1);
    const ic = imageCost(img?.usage);
    const ac = ana ? analysisCost(entry.models.analysis, ana.usage) : { repoTableUsd: null, officialUsd: null };
    const sum = (a, b) => (a === null && b === null ? null : (a ?? 0) + (b ?? 0));
    entry.cost = {
      rateVersionRepo: RATE_VERSION, officialRatesRead: "2026-12-06 developers.openai.com/api/docs/pricing (standard)", krwPerUsd: KRW_PER_USD,
      image: ic, analysis: ac,
      analysisRepoTableNote: mode === "full" ? "analysis model is not in lib/generation/estimated-cost.ts" : null,
      // The repo table has no analysis model: a full run has no complete repo-table total.
      totalRepoTableUsd: mode === "full" ? null : ic.repoTableUsd,
      totalOfficialUsd: sum(ic.officialUsd, ac.officialUsd),
    };
    entry.cost.totalOfficialKrw = entry.cost.totalOfficialUsd === null ? null : Math.round(entry.cost.totalOfficialUsd * KRW_PER_USD);
    entry.cost.imageRepoTableKrw = ic.repoTableUsd === null ? null : Math.round(ic.repoTableUsd * KRW_PER_USD);
    appendFileSync(path.join(outDir, "runs.jsonl"), `${JSON.stringify(entry)}\n`);
    console.log(runId, entry.error ? `ERROR ${entry.error.slice(0, 200)}` : `ok image ${entry.imageWallMs}ms total ${entry.totalWallMs}ms $${entry.cost.totalOfficialUsd?.toFixed(4)} ${entry.preAnalysisRecord?.outcome}`);
    return entry;
  });
}

const fixtures = readFileSync(path.join(outDir, "fixtures", "cases.txt"), "utf8").split("\n").map((s) => s.trim()).filter(Boolean)
  .filter((id) => !only.length || only.includes(id));
const queue = fixtures.flatMap((id) => MODES.map((mode) => [id, mode]));
console.log(`runs planned: ${queue.length}, image attempts so far: ${imageAttempts()}, cap ${MAX_IMAGES}`);
// Worst case per run: 3 withRetry attempts × 3 SDK attempts. Refuse a run once the cap is reached.
async function worker() {
  while (queue.length) {
    if (imageAttempts() + 1 > MAX_IMAGES) { console.log("image cap reached, stopping"); queue.length = 0; return; }
    const [id, mode] = queue.shift();
    await runOne(id, mode);
  }
}
await Promise.all(Array.from({ length: CONCURRENCY }, worker));
console.log(`done. image attempts total: ${imageAttempts()}`);
