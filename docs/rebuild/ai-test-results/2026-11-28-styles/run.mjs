// Style quality check: one fixed pose generation, re-run with several styles. Usage: node run.mjs <repo> <outDir> <genId> <style:bg>...
import { createRequire } from "node:module";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
const [repo, out, genId, ...cases] = process.argv.slice(2);
for (const line of readFileSync(path.join(repo, ".env.local"), "utf8").split("\n")) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
const { createJiti } = createRequire(path.join(repo, "package.json"))("jiti");
const jiti = createJiti(path.join(repo, "x.js"), { alias: { "@": repo } });
const { serverSupabase, REF_BUCKET } = await jiti.import("@/lib/supabase/server");
const { openaiAdapter } = await jiti.import("@/lib/providers/openai");
const { parsePoseState, CANVAS_SIZES } = await jiti.import("@/types/pose");
const { characterMetaSchema } = await jiti.import("@/types/character");
const { buildPromptFigures, characterIdsFromPose } = await jiti.import("@/lib/generation/figures");
const { PAINT_STYLES } = await jiti.import("@/lib/pose/paint-styles");
const sb = serverSupabase();
const { data: gen, error } = await sb.from("generations").select("*").eq("id", genId).single(); if (error) throw error;
const { data: ch } = await sb.from("characters").select("name,meta,ref_path").eq("id", gen.character_id).single();
const dl = async (bucket, p) => { const r = await sb.storage.from(bucket).download(p); if (r.error) throw r.error; return { buffer: Buffer.from(await r.data.arrayBuffer()), mime: r.data.type || "image/png" }; };
const ref = await dl(REF_BUCKET, ch.ref_path); const render = await dl("renders", gen.render_path);
mkdirSync(out, { recursive: true });
writeFileSync(path.join(out, `00-input-character.${ref.mime.split("/")[1]}`), ref.buffer);
writeFileSync(path.join(out, "00-input-pose-render.png"), render.buffer);
const base = parsePoseState(gen.pose);
const ids = characterIdsFromPose(base); const figures = buildPromptFigures(base, ids.length ? ids : [gen.character_id], gen.figure_layout ?? null);
const log = [];
for (const [i, c] of cases.entries()) {
  const [style, background] = c.split(":");
  const pose = { ...base, style, background, renderMode: PAINT_STYLES[style].tone === "line" ? "sketch" : "color" };
  const refPath = PAINT_STYLES[style].reference;
  const styleImage = refPath ? { buffer: readFileSync(path.join(repo, "public", refPath)), mime: "image/jpeg" } : undefined;
  const dims = CANVAS_SIZES[pose.aspect];
  const t = Date.now();
  try {
    const r = await openaiAdapter.generate({ characters: [{ name: ch.name, meta: characterMetaSchema.parse(ch.meta), image: ref }], figures, poseRenderImage: render, styleImage, pose, size: { w: dims.w, h: dims.h, aspect: pose.aspect } });
    const name = `${String(i + 1).padStart(2, "0")}-${style}-${background}.png`;
    writeFileSync(path.join(out, name), r.buffer);
    log.push({ file: name, style, label: PAINT_STYLES[style].label, background, styleImage: Boolean(styleImage), ms: Date.now() - t, model: r.model, usage: r.usage, prompt: r.prompt });
    console.log("done", name, Date.now() - t, "ms");
  } catch (e) { log.push({ style, background, error: String(e?.message ?? e) }); console.log("fail", style, e?.message); }
  writeFileSync(path.join(out, "run.json"), JSON.stringify({ generation: genId, character: ch.name, date: new Date().toISOString(), results: log }, null, 2));
}
