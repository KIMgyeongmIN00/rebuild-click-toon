#!/usr/bin/env node
// Read-only diagnosis of a stuck or failed generation: the DB row, its credit
// ledger and its QStash delivery log, with a verdict on where it stopped.
//
//   node scripts/diagnose-generation.mjs <generation-id>
//   node scripts/diagnose-generation.mjs --owner <user-id>     # that user's last 10
//   node scripts/diagnose-generation.mjs --stuck               # every queued/processing job
//   options: --env <path> (default .env.rebuild.input), --region <qstash region> (default us-east-1)
//
// Needs, by name only: REBUILD_SUPABASE_ACCESS_TOKEN, REBUILD_SUPABASE_PROJECT_REF,
// and for QStash REBUILD_UPSTASH_EMAIL, REBUILD_UPSTASH_DEVELOPER_API_KEY.
// It never writes, and never prints a key or token. Background:
// docs/rebuild/incidents/2026-12-02-stuck-generation.md
import fs from "node:fs";
import { pathToFileURL } from "node:url";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Mirrors app/api/jobs/reap/route.ts.
export const NEVER_STARTED_MINUTES = 20;
export const STUCK_MINUTES = 150;

/**
 * Where a generation stopped, from its row and its QStash events (oldest first).
 * Returns { verdict, next } in Korean for the operator.
 */
export function diagnose(row, events, now = Date.now()) {
  const minutes = (now - Date.parse(row.updated_at)) / 60_000;
  const states = events.map((event) => event.state);
  const lastError = [...events].reverse().find((event) => event.state === "ERROR" || event.state === "FAILED");
  const delivered = events.find((event) => event.state === "DELIVERED");
  if (row.status === "done") {
    return lastError
      ? { verdict: `완료 (QStash 첫 전달이 ${lastError.responseStatus ?? "오류"}로 실패한 뒤 재시도로 성공)`, next: "반복되면 Workers Logs의 [jobs run] 로그를 본다" }
      : { verdict: "정상 완료", next: null };
  }
  if (row.status === "failed") {
    const message = row.error_message ?? "";
    if (/수동 정리/.test(message)) return { verdict: "운영자가 수동으로 실패 처리", next: null };
    if (/작업 큐 전달 실패/.test(message)) return { verdict: "발행 실패 → 즉시 실패·환불됨 (dispatchGeneration)", next: "Workers Logs에서 그 시각의 [jobs dispatch] publish failed 오류를 본다" };
    if (/작업이 시작되지 않음/.test(message)) return { verdict: "시작 안 됨 → 회수 작업이 20분 뒤 실패·환불", next: "QStash 기록 유무로 발행 실패인지 전달 실패인지 가른다" };
    if (/워커 응답 없음/.test(message)) return { verdict: "실행 중 멈춤 → 회수 작업이 150분 뒤 실패·환불", next: "Workers Logs에서 [jobs run] 로그를 본다" };
    return { verdict: `실패: ${message.slice(0, 120) || "(메시지 없음)"}`, next: null };
  }
  if (row.status === "queued") {
    if (!states.includes("CREATED")) {
      return {
        verdict: `QStash에 메시지가 없다 — DB 등록 후 발행 실패 (${Math.round(minutes)}분째 queued)`,
        next: minutes >= NEVER_STARTED_MINUTES ? "회수 작업이 곧 정리한다. 급하면 실패 처리(markFailed와 같은 update + credit_refund)" : "발행 직후일 수 있다. 몇 분 뒤 다시 본다",
      };
    }
    if (delivered || lastError) {
      return {
        verdict: `QStash는 전달했는데 작업을 잡지 못했다 (응답 ${lastError?.responseStatus ?? delivered?.responseStatus ?? "?"})`,
        next: "401이면 서명·APP_URL, 500이면 Workers Logs의 [jobs run] claim failed를 본다",
      };
    }
    return { verdict: `QStash에서 전달 대기 중 (${states.join(" → ")})`, next: "QStash 콘솔에서 지연·한도(일 1,000건)를 본다" };
  }
  if (row.status === "processing") {
    return {
      verdict: `실행 중 (${Math.round(minutes)}분째)${minutes > 15 ? " — 한 번 시도 한도 15분을 넘었다" : ""}`,
      next: minutes > 15 ? "Workers Logs의 [jobs run] 로그와 QStash 재시도 상태를 본다. 150분이면 회수된다" : null,
    };
  }
  return { verdict: `알 수 없는 상태: ${row.status}`, next: null };
}

function readEnv(file) {
  if (!fs.existsSync(file)) throw new Error(`env 파일이 없습니다: ${file} (--env로 지정)`);
  const env = {};
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (match) env[match[1]] = match[2].replace(/^["']|["']$/g, "");
  }
  return env;
}

async function sql(env, query) {
  const response = await fetch(`https://api.supabase.com/v1/projects/${env.REBUILD_SUPABASE_PROJECT_REF}/database/query`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.REBUILD_SUPABASE_ACCESS_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query }),
  });
  const body = await response.json();
  if (!response.ok || !Array.isArray(body)) throw new Error(`DB 조회 실패: ${body?.message ?? response.status}`);
  return body;
}

async function qstashToken(env, region) {
  if (!env.REBUILD_UPSTASH_EMAIL || !env.REBUILD_UPSTASH_DEVELOPER_API_KEY) return null;
  const auth = Buffer.from(`${env.REBUILD_UPSTASH_EMAIL}:${env.REBUILD_UPSTASH_DEVELOPER_API_KEY}`).toString("base64");
  const response = await fetch("https://api.upstash.com/v2/qstash/users", { headers: { Authorization: `Basic ${auth}` } });
  if (!response.ok) throw new Error(`Upstash 관리 API 실패: ${response.status}`);
  const user = (await response.json()).find((item) => item.region === region);
  if (!user) throw new Error(`${region} 리전 QStash 계정이 없습니다`);
  return user.read_only_token;
}

async function qstashEvents(token, region, generationId, from, to) {
  const events = [];
  let cursor;
  for (let page = 0; page < 20; page++) {
    const query = new URLSearchParams({ fromDate: String(from), toDate: String(to), count: "1000" });
    if (cursor) query.set("cursor", cursor);
    const response = await fetch(`https://qstash-${region}.upstash.io/v2/logs?${query}`, { headers: { Authorization: `Bearer ${token}` } });
    if (!response.ok) throw new Error(`QStash 로그 조회 실패: ${response.status}`);
    const body = await response.json();
    for (const event of body.events ?? []) {
      let text = event.body ?? "";
      try { text = Buffer.from(text, "base64").toString("utf8"); } catch { /* keep raw */ }
      if (text.includes(generationId)) events.push(event);
    }
    cursor = body.cursor;
    if (!cursor) break;
  }
  return events.sort((a, b) => a.time - b.time);
}

const kst = (value) => new Date(value).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", hour12: false });

async function main(argv) {
  const option = (name) => { const index = argv.indexOf(name); return index >= 0 ? argv[index + 1] : undefined; };
  const env = readEnv(option("--env") ?? ".env.rebuild.input");
  const region = option("--region") ?? "us-east-1";
  const columns = "id, owner, kind, status, provider, error_message, result_path is not null as has_result, created_at, updated_at";
  let rows;
  if (argv.includes("--stuck")) {
    rows = await sql(env, `select ${columns} from public.generations where status in ('queued','processing') order by created_at`);
  } else if (option("--owner")) {
    const owner = option("--owner");
    if (!UUID.test(owner)) throw new Error("--owner는 사용자 UUID여야 합니다");
    rows = await sql(env, `select ${columns} from public.generations where owner = '${owner}' order by created_at desc limit 10`);
  } else {
    const id = argv.find((arg) => UUID.test(arg));
    if (!id) throw new Error("생성 ID, --owner <uuid>, --stuck 중 하나가 필요합니다");
    rows = await sql(env, `select ${columns} from public.generations where id = '${id}'`);
  }
  if (rows.length === 0) { console.log("해당하는 생성이 없습니다."); return; }

  const token = await qstashToken(env, region).catch((error) => { console.log(`QStash 조회 생략: ${error.message}`); return null; });
  if (!token) console.log("QStash 키가 없어 DB만 봅니다 (REBUILD_UPSTASH_* 필요).");
  for (const row of rows) {
    const created = Date.parse(row.created_at);
    const events = token ? await qstashEvents(token, region, row.id, created - 60_000, Math.min(Date.now(), created + 3 * 60 * 60_000)) : [];
    const ledger = await sql(env, `select delta, reason, bucket, created_at from public.credit_ledger where ref = '${row.id}' order by created_at`);
    const { verdict, next } = diagnose(row, events);
    console.log(`\n■ ${row.id}  ${row.kind} · ${row.status}  (요청 ${kst(row.created_at)}, 마지막 변경 ${kst(row.updated_at)})`);
    if (token) console.log(`  QStash: ${events.length ? events.map((event) => `${event.state}${event.responseStatus ? ` ${event.responseStatus}` : ""}`).join(" → ") : "기록 없음"}`);
    console.log(`  크레딧: ${ledger.length ? ledger.map((entry) => `${entry.reason} ${entry.delta} (${entry.bucket})`).join(", ") : "기록 없음 (무제한 플랜이거나 차감 전)"}`);
    console.log(`  판정: ${verdict}`);
    if (next) console.log(`  다음: ${next}`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main(process.argv.slice(2)).catch((error) => { console.error(error.message); process.exit(1); });
}
