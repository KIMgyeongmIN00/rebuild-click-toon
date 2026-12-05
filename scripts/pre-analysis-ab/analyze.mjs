// Per-mode aggregates of the pre-analysis A/B runs.
//   node scripts/pre-analysis-ab/analyze.mjs <dir> [--scoring scoring.csv,scoring.claude.csv] [--by-case] [--json]
// Reads <dir>/runs.jsonl (latest successful run of each case × mode unless --all-runs)
// and the scoring files (1/0, y/n, true/false; blank = not rated).
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const dir = args[0];
if (!dir || dir.startsWith("--")) throw new Error("usage: analyze.mjs <dir> [--scoring a.csv,b.csv] [--by-case] [--all-runs] [--json]");
const opt = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : null; };
const has = (name) => args.includes(`--${name}`);
const scoringFiles = (opt("scoring") ?? "scoring.csv,scoring.claude.csv").split(",").filter((f) => existsSync(path.join(dir, f)));

const all = readFileSync(path.join(dir, "runs.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const key = (r) => `${r.caseId}|${r.mode}`;
const runs = has("all-runs") ? all : [...all.reduce((m, r) => (!r.error || !m.has(key(r)) ? m.set(key(r), r) : m), new Map()).values()];
const modes = [...new Set(runs.map((r) => r.mode))].sort((a, b) => ["off", "facing", "full"].indexOf(a) - ["off", "facing", "full"].indexOf(b));

const call = (r, kind) => r.calls.filter((c) => c.kind === kind).at(-1);
const nums = (xs) => xs.filter((x) => typeof x === "number" && Number.isFinite(x)).sort((a, b) => a - b);
const pct = (xs, p) => (xs.length ? xs[Math.min(xs.length - 1, Math.ceil(p / 100 * xs.length) - 1)] : null);
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const stats = (values) => { const xs = nums(values); return { n: xs.length, mean: mean(xs), p50: pct(xs, 50), p95: pct(xs, 95) }; };

function parseCsv(text) {
  const rows = [];
  let row = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') quoted = false; else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(cell); cell = ""; } else if (ch === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; } else if (ch !== "\r") cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [head, ...body] = rows;
  return body.filter((r) => r.some(Boolean)).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
}
const truth = (v) => { const s = String(v).trim().toLowerCase(); return ["1", "y", "yes", "true", "o", "✓"].includes(s) ? 1 : ["0", "n", "no", "false", "x", "✗"].includes(s) ? 0 : null; };
const CRITERIA = ["facing_correct", "head_correct", "pose_match", "crop_match", "figure_count_ok", "identity_ok", "style_ok"];

const out = { runs: runs.length, perMode: {}, scoring: {} };
for (const mode of modes) {
  const rs = runs.filter((r) => r.mode === mode);
  out.perMode[mode] = {
    runs: rs.length,
    errors: rs.filter((r) => r.error).length,
    imageRetries: rs.reduce((n, r) => n + (r.retries?.image ?? 0), 0),
    analysisOutcomes: Object.fromEntries(Object.entries(rs.reduce((m, r) => ({ ...m, [r.preAnalysisRecord?.outcome ?? "?"]: (m[r.preAnalysisRecord?.outcome ?? "?"] ?? 0) + 1 }), {}))),
    totalWallMs: stats(rs.map((r) => r.totalWallMs)),
    imageWallMs: stats(rs.map((r) => call(r, "image")?.wallMs)),
    imageProcessingMs: stats(rs.map((r) => call(r, "image")?.processingMs)),
    analysisWallMs: stats(rs.map((r) => call(r, "analysis")?.wallMs)),
    promptChars: stats(rs.map((r) => r.prompt?.chars)),
    imageInputTextTokens: stats(rs.map((r) => call(r, "image")?.usage?.input_tokens_details?.text_tokens)),
    imageOutputTokens: stats(rs.map((r) => call(r, "image")?.usage?.output_tokens)),
    analysisInputTokens: stats(rs.map((r) => call(r, "analysis")?.usage?.input_tokens)),
    analysisOutputTokens: stats(rs.map((r) => call(r, "analysis")?.usage?.output_tokens)),
    costOfficialUsd: stats(rs.map((r) => r.cost?.totalOfficialUsd)),
    costOfficialKrw: stats(rs.map((r) => r.cost?.totalOfficialKrw)),
    imageCostRepoTableUsd: stats(rs.map((r) => r.cost?.image.repoTableUsd)),
  };
}
for (const file of scoringFiles) {
  const rows = parseCsv(readFileSync(path.join(dir, file), "utf8"));
  const result = {};
  for (const mode of modes) {
    const mine = rows.filter((r) => r.mode === mode);
    result[mode] = Object.fromEntries(CRITERIA.map((c) => {
      const vals = mine.map((r) => truth(r[c])).filter((v) => v !== null);
      return [c, { ok: vals.filter(Boolean).length, rated: vals.length, rate: vals.length ? vals.filter(Boolean).length / vals.length : null }];
    }));
    // All criteria true for the image.
    const full = mine.map((r) => CRITERIA.map((c) => truth(r[c]))).filter((v) => v.every((x) => x !== null));
    result[mode].all_ok = { ok: full.filter((v) => v.every(Boolean)).length, rated: full.length };
  }
  if (has("by-case")) result.byCase = Object.fromEntries([...new Set(rows.map((r) => r.case))].map((c) => [c, Object.fromEntries(rows.filter((r) => r.case === c).map((r) => [r.mode, CRITERIA.map((k) => r[k] || "·").join("")]))]));
  out.scoring[file] = result;
}

if (has("json")) {
  console.log(JSON.stringify(out, null, 2));
} else {
  const f = (v, d = 0) => (v === null || v === undefined ? "—" : Number(v).toFixed(d));
  console.log(`runs: ${out.runs} (${has("all-runs") ? "all" : "latest per case × mode"})\n`);
  console.table(Object.fromEntries(modes.map((m) => {
    const s = out.perMode[m];
    return [m, {
      runs: s.runs, errors: s.errors, retries: s.imageRetries,
      "total s mean/p50/p95": `${f(s.totalWallMs.mean / 1000, 1)}/${f(s.totalWallMs.p50 / 1000, 1)}/${f(s.totalWallMs.p95 / 1000, 1)}`,
      "analysis s mean": s.analysisWallMs.n ? f(s.analysisWallMs.mean / 1000, 1) : "—",
      "prompt chars": f(s.promptChars.mean),
      "img text tok": f(s.imageInputTextTokens.mean),
      "cost $ mean": f(s.costOfficialUsd.mean, 4),
      "cost ₩ mean": f(s.costOfficialKrw.mean),
    }];
  })));
  for (const [file, result] of Object.entries(out.scoring)) {
    console.log(`\nscoring: ${file}`);
    console.table(Object.fromEntries(modes.map((m) => [m, Object.fromEntries([...CRITERIA, "all_ok"].map((c) => [c, `${result[m][c].ok}/${result[m][c].rated}`]))])));
    if (result.byCase) { console.log(`by case (${CRITERIA.join(" ")})`); console.table(result.byCase); }
  }
  if (!scoringFiles.length) console.log("\n(no scoring files yet: fill scoring.csv)");
}
