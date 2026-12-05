// QA-02 paid comparison: the same input generated without and with the pre-generation analysis.
// Usage: node run.mjs <repo> <outDir> [--analysis-only] [caseId...]
// Reads OPENAI_API_KEY (and optional OPENAI_ANALYSIS_MODEL / OPENAI_POSE_MODEL) from <repo>/.env.local; never prints them.
import { createRequire } from "node:module";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const [repo, out] = args;
const analysisOnly = args.includes("--analysis-only");
const only = args.slice(2).filter((a) => !a.startsWith("--"));
for (const line of readFileSync(path.join(repo, ".env.local"), "utf8").split("\n")) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
const { createJiti } = createRequire(path.join(repo, "package.json"))("jiti");
const jiti = createJiti(path.join(repo, "x.js"), { alias: { "@": repo } });
const { openaiAdapter } = await jiti.import("@/lib/providers/openai");
const { buildPromptFigures } = await jiti.import("@/lib/generation/figures");
const P = await jiti.import("@/types/pose");
const { runPreAnalysis, openAIAnalysisCall, preAnalysisModel } = await jiti.import("@/lib/generation/pre-analysis");
const { createUltimateRigPose } = await jiti.import("@/lib/pose/ultimate-rig");
const { characterMetaSchema } = await jiti.import("@/types/character");

const v = path.join(repo, "docs/rebuild/features/generation/verification");
const ref = { buffer: readFileSync(path.join(v, "2026-11-28-styles/00-input-character.jpeg")), mime: "image/jpeg" };
const meta = characterMetaSchema.parse({ mainConcept: "밝고 장난기 많은 대학생.", outfit: "네이비 후드 집업, 흰 티셔츠, 베이지 카고 바지, 흰 운동화.", gender: "male", tags: ["예시"] });
const lm = JSON.parse(readFileSync(path.join(v, "2026-12-05-qa-01-11/input-landmarks.json"), "utf8"));
const png = (p) => ({ buffer: readFileSync(path.join(v, p)), mime: "image/png" });
const IN = { full: "2026-11-28-styles/00-input-pose-render.png", half: "2026-12-05-qa-01-11/input-half-9x16.png", duo: "2026-12-05-qa-01-11/input-duo-16x9.png" };

// Every input is the same workshop render: one mannequin with its back to a low camera (looking up),
// fisheye lens. The camera below approximates that render by eye; it is not the captured value.
const LOW_CAMERA = { position: [0, 0.4, 2.6], target: [0, 1.3, 0], fov: 50 };
const one = (l) => [{ id: "f1", x: l.hips[0], y: l.hips[1], landmarks: l }];
const duo = (set) => set.map((l, i) => ({ id: `f${i + 1}`, x: l.hips[0], y: l.hips[1], landmarks: l }));
const CASES = [];
for (const [key, style, aspect, input, figs] of [
  ["flat", "color_flat", "3:4", IN.full, one(lm.full)],
  ["half", "color_cel", "9:16", IN.half, one(lm.half.lm)],
  ["duo16", "color_cel", "16:9", IN.duo, duo(lm["duo-16x9"])],
]) {
  for (const analysis of [false, true]) CASES.push({ id: `${key}-${analysis ? "with" : "without"}`, style, aspect, input, figs, analysis, rig: false });
}
// A real rig pose facing away from the camera (rest joints, turned 180°) paired with the same back view.
for (const analysis of [false, true]) CASES.push({ id: `rigback-${analysis ? "with" : "without"}`, style: "color_cel", aspect: "3:4", input: IN.full, figs: one(lm.full), analysis, rig: true });

// The fixtures have no rig data: strip the computed facing so the model reads the PNG alone.
const noRigCall = (request) => {
  const lines = request.text.split("\n");
  const scene = JSON.parse(lines[1]);
  for (const f of scene.figures) Object.assign(f, { facingFromRig: null, turnDegrees: null, rig: null });
  lines[1] = JSON.stringify(scene);
  return openAIAnalysisCall({ ...request, text: lines.join("\n") });
};

const logPath = path.join(out, "run.json");
const log = existsSync(logPath) ? JSON.parse(readFileSync(logPath, "utf8")) : { date: new Date().toISOString(), analysisModel: preAnalysisModel(), results: [] };
mkdirSync(out, { recursive: true });
for (const c of CASES.filter((item) => !only.length || only.includes(item.id))) {
  if (analysisOnly && !c.analysis) continue;
  const base = P.DEFAULT_POSE;
  const pose = P.parsePoseState({
    ...base,
    figures: c.figs.map((f, i) => ({
      ...base.figures[0], id: f.id, characterId: "kyle", position: [i * 1.2 - (c.figs.length - 1) * 0.6, 0, 0],
      rotationY: c.rig ? Math.PI : 0, ultimateRigPose: c.rig ? createUltimateRigPose() : undefined,
    })),
    camera: LOW_CAMERA, distortion: { type: "fisheye", strength: 0.5 },
    style: c.style, renderMode: "color", background: "white", aspect: c.aspect, mannequinColors: false,
  });
  const layout = c.figs.map((f) => ({ figureId: f.id, x: f.x, y: f.y, depth: 4, landmarks: f.landmarks }));
  const figures = buildPromptFigures(pose, ["kyle"], layout);
  const poseRenderImage = png(c.input);
  const styleImage = { buffer: readFileSync(path.join(repo, `public/styles/ref/${c.style}.jpg`)), mime: "image/jpeg" };
  const entry = { id: c.id, style: c.style, aspect: c.aspect, input: c.input, analysis: c.analysis, rig: c.rig };
  let analysed = { analysis: null, record: null };
  if (c.analysis) {
    analysed = await runPreAnalysis(
      { pose, figures, characterNames: ["카일"], poseRenderImage },
      { enabled: true, call: c.rig ? openAIAnalysisCall : noRigCall },
    );
    Object.assign(entry, { preAnalysis: analysed.record, sceneAnalysis: analysed.analysis });
    console.log("analysis", c.id, analysed.record.outcome, analysed.record.durationMs, "ms", JSON.stringify(analysed.record.usage), analysed.record.reason ?? "");
  }
  if (analysisOnly) {
    log.results = log.results.filter((x) => x.id !== `${c.id}#analysis`).concat({ ...entry, id: `${c.id}#analysis` });
    writeFileSync(logPath, JSON.stringify(log, null, 2));
    continue;
  }
  const dims = P.CANVAS_SIZES[c.aspect];
  const t = Date.now();
  try {
    const r = await openaiAdapter.generate({
      characters: [{ name: "카일", meta, image: ref }], figures, poseRenderImage, styleImage, pose,
      sceneAnalysis: analysed.analysis, size: { w: dims.w, h: dims.h, aspect: c.aspect },
    });
    writeFileSync(path.join(out, `${c.id}.png`), r.buffer);
    log.results = log.results.filter((x) => x.id !== c.id).concat({ ...entry, ok: true, imageMs: Date.now() - t, model: r.model, usage: r.usage, prompt: r.prompt });
    console.log("image", c.id, Date.now() - t, "ms", JSON.stringify(r.usage));
  } catch (e) {
    log.results = log.results.filter((x) => x.id !== c.id).concat({ ...entry, ok: false, error: String(e?.message ?? e).slice(0, 500) });
    console.log("fail", c.id, String(e?.message ?? e).slice(0, 300));
  }
  writeFileSync(logPath, JSON.stringify(log, null, 2));
}
