// QA-01/QA-11 paid before/after check. Usage: node run.mjs <newRepo> <oldRepo> <outDir> [caseId...]
import { createRequire } from "node:module";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import path from "node:path";

const [repo, oldRepo, out, ...only] = process.argv.slice(2);
for (const line of readFileSync(path.join(repo, ".env.local"), "utf8").split("\n")) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
const { createJiti } = createRequire(path.join(repo, "package.json"))("jiti");
const load = async (root) => {
  const jiti = createJiti(path.join(root, "x.js"), { alias: { "@": root }, moduleCache: false });
  return {
    adapter: (await jiti.import("@/lib/providers/openai")).openaiAdapter,
    figures: (await jiti.import("@/lib/generation/figures")).buildPromptFigures,
    pose: await jiti.import("@/types/pose"),
  };
};
const code = { before: await load(oldRepo), after: await load(repo) };
const { characterMetaSchema } = await createJiti(path.join(repo, "x.js"), { alias: { "@": repo } }).import("@/types/character");

const fixtureDir = path.join(repo, "docs/rebuild/features/generation/verification/2026-11-28-styles");
const ref = { buffer: readFileSync(path.join(fixtureDir, "00-input-character.jpeg")), mime: "image/jpeg" };
const meta = characterMetaSchema.parse({ mainConcept: "밝고 장난기 많은 대학생.", outfit: "네이비 후드 집업, 흰 티셔츠, 베이지 카고 바지, 흰 운동화.", gender: "male", tags: ["예시"] });
const lm = JSON.parse(readFileSync(path.join(out, "inputs/landmarks.json"), "utf8"));
const img = (name) => ({ buffer: readFileSync(path.join(out, "inputs", name)), mime: "image/png" });

const one = (landmarks) => [{ id: "f1", x: landmarks.hips[0], y: landmarks.hips[1], landmarks }];
const duo = (set) => set.map((landmarks, i) => ({ id: `f${i + 1}`, x: landmarks.hips[0], y: landmarks.hips[1], landmarks }));
const CASES = [
  { id: "flat-before", ver: "before", aspect: "3:4", style: "color_flat", input: "full-3x4.png", figs: one(lm.full) },
  { id: "flat-after", ver: "after", aspect: "3:4", style: "color_flat", input: "full-3x4.png", figs: one(lm.full) },
  { id: "half-before", ver: "before", aspect: "9:16", style: "color_cel", input: "half-9x16.png", figs: one(lm.half.lm) },
  { id: "half-after", ver: "after", aspect: "9:16", style: "color_cel", input: "half-9x16.png", figs: one(lm.half.lm) },
  { id: "duo16-before", ver: "before", aspect: "16:9", style: "color_cel", input: "duo-16x9.png", figs: duo(lm["duo-16x9"]) },
  { id: "duo16-after", ver: "after", aspect: "16:9", style: "color_cel", input: "duo-16x9.png", figs: duo(lm["duo-16x9"]) },
  { id: "duo43-after", ver: "after", aspect: "4:3", style: "color_cel", input: "duo-4x3.png", figs: duo(lm["duo-4x3"]) },
];

const logPath = path.join(out, "run.json");
const log = existsSync(logPath) ? JSON.parse(readFileSync(logPath, "utf8")) : { date: new Date().toISOString(), results: [] };
mkdirSync(out, { recursive: true });
for (const c of CASES.filter((item) => !only.length || only.includes(item.id))) {
  const { adapter, figures: buildFigures, pose: P } = code[c.ver];
  const base = P.DEFAULT_POSE;
  const pose = P.parsePoseState({
    ...base,
    figures: c.figs.map((f, i) => ({ ...base.figures[0], id: f.id, characterId: "kyle", position: [i * 1.2, 0, 0] })),
    style: c.style, renderMode: "color", background: "white", aspect: c.aspect, mannequinColors: false,
  });
  const layout = c.figs.map((f) => ({ figureId: f.id, x: f.x, y: f.y, depth: 4, landmarks: f.landmarks }));
  const figures = buildFigures(pose, ["kyle"], layout);
  const dims = P.CANVAS_SIZES[c.aspect] ?? code.after.pose.CANVAS_SIZES[c.aspect];
  const t = Date.now();
  try {
    const r = await adapter.generate({ characters: [{ name: "카일", meta, image: ref }], figures, poseRenderImage: img(c.input), pose, size: { w: dims.w, h: dims.h, aspect: c.aspect } });
    writeFileSync(path.join(out, `${c.id}.png`), r.buffer);
    log.results = log.results.filter((x) => x.id !== c.id).concat({ ...c, figs: undefined, ok: true, ms: Date.now() - t, model: r.model, usage: r.usage, prompt: r.prompt });
    console.log("done", c.id, Date.now() - t, "ms", JSON.stringify(r.usage));
  } catch (e) {
    log.results = log.results.filter((x) => x.id !== c.id).concat({ ...c, figs: undefined, ok: false, error: String(e?.message ?? e).slice(0, 500) });
    console.log("fail", c.id, String(e?.message ?? e).slice(0, 300));
  }
  writeFileSync(logPath, JSON.stringify(log, null, 2));
}
