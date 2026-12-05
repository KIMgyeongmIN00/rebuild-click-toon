// Builds runs.csv, index.html and the scoring.csv template from <dir>/runs.jsonl.
//   node scripts/pre-analysis-ab/report.mjs <dir>
// The latest successful run of each case × mode is shown; runs.csv lists every run.
// scoring.csv is written only when it does not exist yet (it holds human ratings).
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";

const dir = process.argv[2];
if (!dir) throw new Error("usage: report.mjs <dir>");
const runs = readFileSync(path.join(dir, "runs.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const cases = readFileSync(path.join(dir, "fixtures", "cases.txt"), "utf8").split("\n").map((s) => s.trim()).filter(Boolean);
const MODES = ["off", "facing", "full"];

const call = (r, kind) => r.calls.filter((c) => c.kind === kind).at(-1) ?? null;
const flat = (r) => {
  const img = call(r, "image");
  const ana = call(r, "analysis");
  const iu = img?.usage ?? {};
  const au = ana?.usage ?? {};
  return {
    runId: r.runId, caseId: r.caseId, mode: r.mode, startedAt: r.startedAt, endedAt: r.endedAt, gitSha: r.gitSha, gitDirty: r.gitDirty,
    fixturePngSha256: r.fixture.pngSha256, fixtureJsonSha256: r.fixture.jsonSha256,
    aspect: r.aspect, requestedSize: r.requestedSize, imageModel: r.models.image, analysisModel: r.models.analysis ?? "", quality: r.quality,
    style: r.style, background: r.background, renderMode: r.renderMode, figureCount: r.figureCount, characterCount: r.characterCount,
    promptChars: r.prompt?.chars ?? "", facingBlock: r.preAnalysisRecord?.facingBlock ?? "", analysisOutcome: r.preAnalysisRecord?.outcome ?? "",
    overrides: (r.preAnalysisRecord?.overrides ?? []).join(" | "), fallbackReason: r.preAnalysisRecord?.reason ?? "",
    imgStatus: img?.status ?? "", imgRequestId: img?.requestId ?? "", imgProcessingMs: img?.processingMs ?? "", imgWallMs: img?.wallMs ?? "", imageRetries: r.retries?.image ?? "",
    imgInputTextTokens: iu.input_tokens_details?.text_tokens ?? "", imgInputImageTokens: iu.input_tokens_details?.image_tokens ?? "",
    imgInputCachedTokens: iu.input_tokens_details?.cached_tokens ?? "", imgOutputImageTokens: iu.output_tokens_details?.image_tokens ?? "",
    imgOutputTextTokens: iu.output_tokens_details?.text_tokens ?? "", imgTotalTokens: iu.total_tokens ?? "",
    anaStatus: ana?.status ?? "", anaRequestId: ana?.requestId ?? "", anaProcessingMs: ana?.processingMs ?? "", anaWallMs: ana?.wallMs ?? "", analysisRetries: r.retries?.analysis ?? "",
    anaInputTokens: au.input_tokens ?? "", anaCachedTokens: au.input_tokens_details?.cached_tokens ?? "", anaCacheWriteTokens: au.input_tokens_details?.cache_write_tokens ?? "",
    anaOutputTokens: au.output_tokens ?? "", anaReasoningTokens: au.output_tokens_details?.reasoning_tokens ?? "",
    imageCostRepoUsd: r.cost?.image.repoTableUsd ?? "", imageCostOfficialUsd: r.cost?.image.officialUsd ?? "", analysisCostOfficialUsd: r.cost?.analysis.officialUsd ?? "",
    totalOfficialUsd: r.cost?.totalOfficialUsd ?? "", totalOfficialKrw: r.cost?.totalOfficialKrw ?? "", krwPerUsd: r.cost?.krwPerUsd ?? "",
    totalWallMs: r.totalWallMs ?? "", imageWallMsAdapter: r.imageWallMs ?? "",
    rlRemainingRequests: img?.headers?.["x-ratelimit-remaining-requests"] ?? "", rlRemainingTokens: img?.headers?.["x-ratelimit-remaining-tokens"] ?? "",
    outFile: r.output?.jpg.file ?? "", outSha256: r.output?.sha256 ?? "", outBytes: r.output?.bytes ?? "", outWidth: r.output?.width ?? "", outHeight: r.output?.height ?? "", outFormat: r.output?.format ?? "",
    error: r.error ?? "",
  };
};
const csv = (rows) => {
  const cols = Object.keys(rows[0]);
  const cell = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  return [cols.join(","), ...rows.map((row) => cols.map((c) => cell(row[c])).join(","))].join("\n") + "\n";
};
writeFileSync(path.join(dir, "runs.csv"), csv(runs.map(flat)));

const scoringPath = path.join(dir, "scoring.csv");
if (!existsSync(scoringPath)) {
  const rows = cases.flatMap((c) => MODES.map((m) => ({ case: c, mode: m, facing_correct: "", head_correct: "", pose_match: "", crop_match: "", figure_count_ok: "", identity_ok: "", style_ok: "", notes: "" })));
  writeFileSync(scoringPath, csv(rows));
}

// ── index.html (static, no scripts) ──
const latest = (c, m) => runs.filter((r) => r.caseId === c && r.mode === m && !r.error).at(-1) ?? runs.filter((r) => r.caseId === c && r.mode === m).at(-1);
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const sec = (ms) => (typeof ms === "number" ? `${(ms / 1000).toFixed(1)}s` : "—");
const block = (r) => {
  const text = r.prompt?.text ?? "";
  const start = text.indexOf("\nBODY DIRECTION");
  const start2 = text.indexOf("\nSCENE ANALYSIS");
  const from = start >= 0 ? start : start2;
  if (from < 0) return "(추가 블록 없음 — 기존 프롬프트)";
  const end = text.indexOf("\nPRIORITY:", from);
  return text.slice(from + 1, end < 0 ? undefined : end);
};
const cell = (r) => {
  if (!r) return `<td class="empty">실행 없음</td>`;
  if (r.error) return `<td class="empty">오류: ${esc(r.error.slice(0, 200))}</td>`;
  const img = call(r, "image");
  const ana = call(r, "analysis");
  const iu = img?.usage ?? {};
  return `<td><img src="${esc(r.output.jpg.file)}" alt="${esc(r.caseId)} ${esc(r.mode)}" loading="lazy">
<dl>
<dt>비용(공식 표준가)</dt><dd>$${r.cost.totalOfficialUsd?.toFixed(4)} · ${r.cost.totalOfficialKrw}원</dd>
<dt>지연</dt><dd>전체 ${sec(r.totalWallMs)} · 이미지 ${sec(img?.wallMs)}${ana ? ` · 분석 ${sec(ana.wallMs)}` : ""}</dd>
<dt>이미지 토큰</dt><dd>입력 텍스트 ${iu.input_tokens_details?.text_tokens ?? "—"} · 입력 이미지 ${iu.input_tokens_details?.image_tokens ?? "—"} · 출력 ${iu.output_tokens ?? "—"}</dd>
${ana ? `<dt>분석 토큰</dt><dd>입력 ${ana.usage?.input_tokens ?? "—"} · 출력 ${ana.usage?.output_tokens ?? "—"} (추론 ${ana.usage?.output_tokens_details?.reasoning_tokens ?? "—"}) · ${esc(r.preAnalysisRecord.outcome)}</dd>` : ""}
<dt>프롬프트</dt><dd>${r.prompt.chars}자${r.preAnalysisRecord?.overrides?.length ? ` · 덮어쓰기 ${esc(r.preAnalysisRecord.overrides.join("; "))}` : ""}</dd>
</dl>
<details><summary>추가된 블록</summary><pre>${esc(block(r))}</pre></details></td>`;
};
const rows = cases.map((c) => {
  const fx = JSON.parse(readFileSync(path.join(dir, "fixtures", `${c}.json`), "utf8"));
  const facing = fx.serverFacing.figures.map((f, i) => `${i + 1}: 몸 ${f.body} · 머리 ${f.head}`).join("<br>");
  return `<tr><th scope="row"><img src="fixtures/${esc(c)}.png" alt="${esc(c)} 입력"><p><b>${esc(fx.label)}</b><br><code>${esc(c)}</code> · ${esc(fx.request.pose.aspect)}<br>${facing}<br>카메라 ${esc(fx.serverFacing.camera.angle)} (${fx.serverFacing.camera.pitchDegrees}°)</p></th>${MODES.map((m) => cell(latest(c, m))).join("")}</tr>`;
}).join("\n");
const html = `<!DOCTYPE html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>생성 전 분석 A/B (off · facing · full) — 2026-12-06</title>
<style>
body{font:14px/1.5 system-ui,-apple-system,sans-serif;margin:16px;color:#1d1b20;background:#faf9fb}
table{border-collapse:collapse;width:100%;table-layout:fixed}
th,td{border:1px solid #ddd;padding:8px;vertical-align:top;background:#fff}
thead th{background:#f1eef5;position:sticky;top:0}
img{width:100%;height:auto;display:block;border-radius:6px;background:#eee}
dl{margin:6px 0;font-size:12px}dt{color:#6b6475;float:left;clear:left;width:5.5em}dd{margin:0 0 2px 5.8em}
pre{white-space:pre-wrap;font-size:11px;background:#f6f5f8;padding:6px;border-radius:4px}
.empty{color:#999;text-align:center}
code{font-size:12px}
@media (max-width:700px){table,thead,tbody,tr,th,td{display:block;width:auto}thead{display:none}}
</style></head><body>
<h1>생성 전 분석 A/B — off · facing · full</h1>
<p>입력은 실제 작업실 캡처(헤드리스 Chrome)이고, 각 칸은 같은 입력으로 모드만 바꿔 한 번씩 생성한 결과입니다. 비용은 2026-12-06 OpenAI 공식 표준 단가 기준 추정치(환율 ${runs[0]?.cost?.krwPerUsd ?? "?"}원/USD 가정)입니다. 원본 기록은 <code>runs.jsonl</code>, 평가는 <code>scoring.csv</code>.</p>
<table><thead><tr><th>입력(작업실 캡처)</th><th>off (기존)</th><th>facing (리그 방향 줄만)</th><th>full (분석 호출)</th></tr></thead>
<tbody>
${rows}
</tbody></table>
</body></html>
`;
writeFileSync(path.join(dir, "index.html"), html);
console.log(`runs: ${runs.length}; wrote runs.csv, index.html${existsSync(scoringPath) ? "" : ", scoring.csv"}`);
