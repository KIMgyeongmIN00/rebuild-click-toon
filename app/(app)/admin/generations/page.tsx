import { notFound } from "next/navigation";
import { Button, ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { isAdmin } from "@/lib/auth/admin";
import {
  countReasons, describeCredit, describePublish, describeStage, failureReason, isStuck, STUCK_MINUTES,
  type LedgerRow, type OutboxState,
} from "@/lib/generation/diagnosis";
import { redact } from "@/lib/server/log";
import { serverSupabase } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session";
import { choice } from "@/lib/ui/selected";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const metadata = { title: "생성 작업" };

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LIMIT = 100;
const VIEWS = [["all", "전체"], ["failed", "실패"], ["active", "진행 중"]] as const;
const timestamp = new Intl.DateTimeFormat("ko-KR", { dateStyle: "short", timeStyle: "medium", timeZone: "Asia/Seoul" });
const time = (value: string | null | undefined) => value ? timestamp.format(new Date(value)) : "없음";

type Generation = {
  id: string; status: string; kind: string; provider: string; model: string | null;
  error_message: string | null; created_at: string; updated_at: string;
};
type Execution = { id: string; execution_stage: string | null; execution_expires_at: string | null };
type Delivery = {
  unpublished: number; oldest_unpublished_seconds: number; last_published_at: string | null; delivery_failures: number;
};

function Stat({ label, value, note, alert = false }: { label: string; value: string; note: string; alert?: boolean }) {
  return (
    <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4">
      <dt className="text-sm text-[var(--muted)]">{label}</dt>
      <dd className={cn("mt-1 text-xl font-semibold tabular-nums", alert && "text-[var(--danger)]")}>{value}</dd>
      <dd className="mt-1 text-xs text-[var(--muted)]">{note}</dd>
    </div>
  );
}

/** Counts for the whole service. Each part is read alone, so one failed query leaves the rest. */
async function Health({ now }: { now: number }) {
  const db = serverSupabase();
  const since = new Date(now - 86_400_000).toISOString();
  const [delivery, stuck, recent, failed, refunds] = await Promise.all([
    db.rpc("generation_delivery_audit"),
    db.from("generations").select("id", { count: "exact", head: true }).in("status", ["queued", "processing"])
      .lt("updated_at", new Date(now - STUCK_MINUTES * 60_000).toISOString()),
    db.from("generations").select("id", { count: "exact", head: true }).gte("created_at", since),
    db.from("generations").select("error_message", { count: "exact" }).eq("status", "failed").gte("created_at", since)
      .order("created_at", { ascending: false }).limit(500),
    db.rpc("generation_refund_audit"),
  ]);
  const queue = delivery.error ? null : delivery.data as Delivery;
  const missing = refunds.error ? null : Number((refunds.data as { missing: number }).missing);
  const count = (result: { count: number | null; error: unknown }) => result.error ? null : result.count ?? 0;
  const show = (value: number | null) => value === null ? "확인 못 함" : `${value.toLocaleString("ko-KR")}건`;
  const stuckCount = count(stuck), failedCount = count(failed);
  const reasons = countReasons((failed.data ?? []).map((row) => row.error_message as string | null));
  return (
    <section aria-labelledby="health-title" className="space-y-3">
      <h2 id="health-title" className="text-lg font-semibold">지금 상태</h2>
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="보내지 못한 작업" value={show(queue && queue.unpublished)} alert={!!queue?.unpublished && queue.oldest_unpublished_seconds > 120}
          note={queue ? (queue.unpublished ? `가장 오래된 작업 ${Math.ceil(queue.oldest_unpublished_seconds / 60)}분째` : `마지막 발송 ${time(queue.last_published_at)}`) : "0023 적용 여부를 확인하세요"} />
        <Stat label="멈춘 작업" value={show(stuckCount)} alert={!!stuckCount} note={`${STUCK_MINUTES}분 넘게 변화 없음`} />
        <Stat label="24시간 실패" value={show(failedCount)} alert={!!failedCount} note={`전체 ${show(count(recent))} 중`} />
        <Stat label="크레딧 반환 누락" value={show(missing)} alert={!!missing} note="실패했지만 돌려주지 않은 작업" />
      </dl>
      {reasons.length > 0 && (
        <p className="text-sm">
          <span className="text-[var(--muted)]">24시간 실패 이유 </span>
          {reasons.map(([reason, total]) => `${reason} ${total}건`).join(" · ")}
        </p>
      )}
    </section>
  );
}

export default async function AdminGenerationsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!isAdmin(await getSessionUser())) notFound();

  const params = await searchParams;
  const requested = typeof params.id === "string" ? params.id.trim() : "";
  const lookup = ID.test(requested) ? requested : null;
  const invalid = !!requested && !lookup;
  const view = VIEWS.find(([key]) => key === params.view)?.[0] ?? "all";
  const now = new Date().getTime();

  // Never select prompts, images or member details. Error text is classified and redacted.
  const db = serverSupabase();
  let query = db.from("generations").select("id,status,kind,provider,model,error_message,created_at,updated_at")
    .order("created_at", { ascending: false }).limit(LIMIT);
  if (lookup) query = query.eq("id", lookup);
  else if (view === "failed") query = query.eq("status", "failed");
  else if (view === "active") query = query.in("status", ["queued", "processing"]);
  const list = invalid ? { data: [], error: null } : await query.returns<Generation[]>();
  const rows = list.data ?? [];
  const ids = rows.map((row) => row.id);
  const none = { data: [], error: null };
  const [executions, outboxes, ledger, calls] = ids.length ? await Promise.all([
    db.from("generations").select("id,execution_stage,execution_expires_at").in("id", ids).returns<Execution[]>(),
    db.from("job_outbox").select("generation_id,mode,status,attempts,publish_round,last_error").in("generation_id", ids)
      .returns<(OutboxState & { generation_id: string })[]>(),
    db.from("credit_ledger").select("ref,reason,delta").in("reason", ["generation", "refund"]).in("ref", ids)
      .returns<(LedgerRow & { ref: string })[]>(),
    db.from("ai_call_events").select("generation_id,cost_usd").in("generation_id", ids).not("cost_usd", "is", null)
      .returns<{ generation_id: string; cost_usd: number | string }[]>(),
  ]) : [none, none, none, none];
  const executionOf = new Map((executions.data ?? []).map((row) => [row.id, row]));
  const outboxOf = new Map((outboxes.data ?? []).map((row) => [row.generation_id, row]));
  const costOf = new Map<string, number>();
  for (const call of calls.data ?? []) costOf.set(call.generation_id, (costOf.get(call.generation_id) ?? 0) + Number(call.cost_usd));
  const unavailable = [
    (executions.error || outboxes.error) && "실행 단계와 발송", ledger.error && "크레딧", calls.error && "비용",
  ].filter(Boolean);

  return (
    <main className="mx-auto min-w-0 max-w-6xl space-y-8 px-4 py-6 sm:px-6">
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">생성 작업</h1>
        <p className="text-sm text-[var(--muted)]">새로고침하면 갱신돼요. 시각은 한국 표준시, 비용은 AI 호출 기록의 추정치예요.</p>
      </header>

      <Health now={now} />

      <section aria-labelledby="jobs-title" className="space-y-4">
        <h2 id="jobs-title" className="text-lg font-semibold">작업 목록</h2>
        <form className="flex flex-wrap items-end gap-3" action="/admin/generations" method="get" role="search">
          <div className="w-full space-y-2 sm:max-w-sm">
            <label htmlFor="job-id" className="block text-sm font-medium">작업 ID</label>
            <Input id="job-id" name="id" defaultValue={requested.slice(0, 36)} maxLength={36} spellCheck={false} autoComplete="off"
              aria-invalid={invalid} aria-describedby={invalid ? "job-id-error" : undefined} className="h-10" />
          </div>
          <Button type="submit" size="lg">찾기</Button>
          {invalid && <p id="job-id-error" role="alert" className="w-full text-sm text-[var(--danger)]">36자리 ID를 입력해 주세요.</p>}
        </form>
        <nav aria-label="작업 상태" className="flex flex-wrap gap-2">
          {VIEWS.map(([key, label]) => {
            const on = !requested && view === key;
            return (
              <ButtonLink key={key} variant="outline" href={key === "all" ? "/admin/generations" : `/admin/generations?view=${key}`}
                prefetch={false} aria-current={on ? "page" : undefined} className={choice(on)}>{label}</ButtonLink>
            );
          })}
        </nav>

        {unavailable.length > 0 && <p role="status" className="text-sm text-[var(--danger)]">{unavailable.join(", ")} 기록을 불러오지 못했어요. DB 변경이 적용됐는지 확인해 주세요.</p>}
        {list.error ? <p role="alert" className="text-sm text-[var(--danger)]">작업 목록을 불러오지 못했어요.</p>
          : !rows.length ? (!invalid && <EmptyState>{lookup ? "이 ID의 작업이 없어요." : "해당하는 작업이 없어요."}</EmptyState>)
          : (
            <div role="region" aria-label="생성 작업 표" tabIndex={0}
              className="overflow-x-auto rounded-lg border border-[var(--border)] bg-[var(--surface)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50">
              <table className="w-full min-w-[66rem] text-left text-sm">
                <thead className="bg-[var(--surface-2)]">
                  <tr>{["접수 시각 / ID", "단계", "실패 이유", "발송", "크레딧", "모델 / 비용"].map((label) => (
                    <th key={label} scope="col" className="px-4 py-3 font-semibold">{label}</th>
                  ))}</tr>
                </thead>
                <tbody>{rows.map((row) => {
                  const state = { ...row, ...executionOf.get(row.id) };
                  const outbox = outboxOf.get(row.id);
                  const credit = describeCredit(row.status, (ledger.data ?? []).filter((entry) => entry.ref === row.id));
                  const cost = costOf.get(row.id);
                  return (
                    <tr key={row.id} className="border-t border-[var(--border)] align-top">
                      <th scope="row" className="px-4 py-3 font-normal">
                        <span className="block whitespace-nowrap tabular-nums">{time(row.created_at)}</span>
                        <span className="block font-mono text-xs text-[var(--muted)]">{row.id}</span>
                      </th>
                      <td className="whitespace-nowrap px-4 py-3">
                        <span className={cn("block font-medium", (row.status === "failed" || isStuck(state, now)) && "text-[var(--danger)]")}>
                          {executions.error && row.status === "failed" ? "실패" : describeStage(state, outbox, now)}
                        </span>
                        <span className="block whitespace-nowrap text-xs tabular-nums text-[var(--muted)]">{time(row.updated_at)}</span>
                      </td>
                      <td className="max-w-xs px-4 py-3">
                        {row.status === "failed" ? <>
                          <span className="block">{failureReason(row.error_message)}</span>
                          {row.error_message && <span className="block break-words text-xs text-[var(--muted)]">{redact(row.error_message).slice(0, 160)}</span>}
                        </> : "—"}
                      </td>
                      <td className="px-4 py-3">{outboxes.error ? "확인 못 함" : describePublish(outbox)}</td>
                      <td className={cn("whitespace-nowrap px-4 py-3", credit.missing && "font-medium text-[var(--danger)]")}>{ledger.error ? "확인 못 함" : credit.label}</td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <span className="block">{row.kind === "concept" ? "컨셉아트" : "포즈"} · {row.model ?? row.provider}</span>
                        <span className="block text-xs text-[var(--muted)]">{cost == null ? "비용 미확인" : `약 $${cost.toFixed(5)}`}</span>
                        <ButtonLink variant="link" size="text" prefetch={false} href={`/admin/ai-usage?id=${row.id}`} className="text-xs underline">AI 호출 보기</ButtonLink>
                      </td>
                    </tr>
                  );
                })}</tbody>
              </table>
            </div>
          )}
        {rows.length === LIMIT && <p className="text-sm text-[var(--muted)]">최신 {LIMIT}건까지 보여요. 더 오래된 작업은 ID로 찾아 주세요.</p>}
      </section>
    </main>
  );
}
