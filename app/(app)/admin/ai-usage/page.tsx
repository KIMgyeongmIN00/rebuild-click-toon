import Link from "next/link";
import { notFound } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { isAdmin } from "@/lib/auth/admin";
import { serverSupabase } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "AI 사용량" };

const periods = [1, 7, 30] as const;
const rowLimit = 100;
const idFormat = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const count = new Intl.NumberFormat("ko-KR");
const dollars = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 9,
});
const timestamp = new Intl.DateTimeFormat("ko-KR", {
  dateStyle: "medium",
  timeStyle: "medium",
  timeZone: "Asia/Seoul",
});
const focus = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50";
const operationNames: Record<string, string> = {
  image_generation: "포즈 이미지 생성",
  concept_generation: "캐릭터 컨셉아트",
  scene_analysis: "생성 전 장면 분석",
  rag_query_embedding: "RAG 검색 임베딩",
  rag_backfill_analysis: "백필 이미지 분석",
  rag_backfill_embedding: "백필 텍스트 임베딩",
  rag_index_analysis: "자동 색인 이미지 분석",
  rag_index_embedding: "자동 색인 텍스트 임베딩",
  reference_pose_observe: "참고 사진 인물 관찰",
  reference_pose_estimate: "참고 사진 자세 추정",
  photo_pose_query_embedding: "사진 자세 예시 검색 임베딩",
  pose_example_index_embedding: "작품 자세 예시 임베딩",
  pose_example_seed_embedding: "검수 자세 예시 임베딩",
};
const eventFields = "id,trace_id,generation_id,operation,provider,model,status,occurred_at,duration_ms,provider_request_id,input_tokens,output_tokens,cached_input_tokens,cache_write_input_tokens,reasoning_tokens,input_text_tokens,input_image_tokens,output_text_tokens,output_image_tokens,total_tokens,cost_usd,rate_version,input_meta,output_meta,error_code";

type Numeric = number | string | null;
type SearchParams = Record<string, string | string[] | undefined>;
type Summary = {
  operation: string;
  provider: string;
  model: string;
  calls: Numeric;
  succeeded: Numeric;
  failed: Numeric;
  known_usage_calls: Numeric;
  known_cost_calls: Numeric;
  unknown_cost_calls: Numeric;
  input_tokens: Numeric;
  output_tokens: Numeric;
  total_tokens: Numeric;
  cost_usd: Numeric;
};

type CallEvent = {
  id: string;
  trace_id: string;
  generation_id: string | null;
  operation: string;
  provider: string;
  model: string;
  status: "ok" | "error";
  occurred_at: string;
  duration_ms: Numeric;
  provider_request_id: string | null;
  input_tokens: Numeric;
  output_tokens: Numeric;
  cached_input_tokens: Numeric;
  cache_write_input_tokens: Numeric;
  reasoning_tokens: Numeric;
  input_text_tokens: Numeric;
  input_image_tokens: Numeric;
  output_text_tokens: Numeric;
  output_image_tokens: Numeric;
  total_tokens: Numeric;
  cost_usd: Numeric;
  rate_version: string | null;
  input_meta: unknown;
  output_meta: unknown;
  error_code: string | null;
};

const numberLabel = (value: Numeric) => value == null ? "미확인" : count.format(Number(value));
const costLabel = (value: Numeric) => value == null ? "미확인" : dollars.format(Number(value));

function UsageSummary({ rows }: { rows: Summary[] }) {
  const priced = rows.filter((row) => row.cost_usd != null);
  const totalCost = priced.length ? priced.reduce((sum, row) => sum + Number(row.cost_usd), 0) : null;
  const unpriced = rows.reduce((sum, row) => sum + Number(row.unknown_cost_calls), 0);
  return (
    <>
      <p className="text-sm">
        집계된 추정 비용 <strong className="tabular-nums">{costLabel(totalCost)}</strong>
        <span className="ms-3 text-[var(--muted)]">비용 미확인 {numberLabel(unpriced)}건</span>
      </p>
      <div className={`overflow-x-auto rounded-lg border border-[var(--border)] bg-[var(--surface)] ${focus}`} role="region" aria-label="단계별 사용량 표" tabIndex={0}>
        <table className="w-full min-w-max text-left text-sm tabular-nums">
          <thead className="bg-[var(--surface-2)]">
            <tr>{["단계 / 모델", "전체 / 성공 / 실패", "토큰 기록 건수", "입력 / 출력 / 총 토큰", "추정 비용", "비용 미확인"].map((label) => (
              <th key={label} scope="col" className="px-4 py-3 font-semibold">{label}</th>
            ))}</tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={`${row.operation}/${row.provider}/${row.model}`} className="border-t border-[var(--border)]">
                <th scope="row" className="px-4 py-3 font-medium">
                  {operationNames[row.operation] ?? row.operation}
                  <span className="block text-xs text-[var(--muted)]">{row.provider} / {row.model}</span>
                </th>
                <td className="px-4 py-3">{numberLabel(row.calls)} / {numberLabel(row.succeeded)} / {numberLabel(row.failed)}</td>
                <td className="px-4 py-3">{numberLabel(row.known_usage_calls)}</td>
                <td className="px-4 py-3">{numberLabel(row.input_tokens)} / {numberLabel(row.output_tokens)} / {numberLabel(row.total_tokens)}</td>
                <td className="px-4 py-3">{costLabel(row.cost_usd)}</td>
                <td className="px-4 py-3">{numberLabel(row.unknown_cost_calls)}건</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

export default async function AdminAiUsagePage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  if (!isAdmin(await getSessionUser())) notFound();

  const params = await searchParams;
  const days = periods.find((period) => String(period) === params.days) ?? 7;
  const requestedId = typeof params.id === "string" ? params.id.trim() : "";
  const lookupId = idFormat.test(requestedId) ? requestedId : null;
  const invalidId = (Array.isArray(params.id) || !!requestedId) && !lookupId;
  const now = new Date();
  const from = new Date(now.getTime() - days * 86_400_000).toISOString();
  const to = now.toISOString();
  const db = serverSupabase();
  const events = db.from("ai_call_events").select(eventFields)
    .order("occurred_at", { ascending: false }).order("id", { ascending: false }).limit(rowLimit);
  const [summary, recent] = await Promise.all([
    lookupId || invalidId ? null : db.rpc("ai_call_usage_summary", { p_from: from, p_to: to }),
    invalidId ? null : (lookupId
      ? events.or(`generation_id.eq.${lookupId},trace_id.eq.${lookupId}`)
      : events.gte("occurred_at", from).lt("occurred_at", to)).returns<CallEvent[]>(),
  ]);
  const summaryRows = Array.isArray(summary?.data) ? summary.data as Summary[] : [];

  return (
    <main className="mx-auto min-w-0 max-w-6xl space-y-8 px-4 py-6 sm:px-6">
      <header className="space-y-2">
        <Link href="/admin/generations" prefetch={false} className={`inline-block rounded text-sm underline underline-offset-4 ${focus}`}>생성 작업 현황</Link>
        <Link href="/admin/feedback" prefetch={false} className={`ms-4 inline-block rounded text-sm underline underline-offset-4 ${focus}`}>결과 피드백</Link>
        <h1 className="text-2xl font-semibold tracking-tight">AI 사용량</h1>
        <p className="text-sm text-[var(--muted)]">공급자가 반환한 토큰 기준 추정치입니다. 실제 청구액과 다를 수 있습니다.</p>
      </header>

      <form className="flex flex-wrap items-end gap-3" action="/admin/ai-usage" method="get" role="search">
        <div className="w-full space-y-2 sm:max-w-sm">
          <label htmlFor="ai-lookup-id" className="block text-sm font-medium">생성 작업 또는 추적 ID</label>
          <Input id="ai-lookup-id" name="id" defaultValue={requestedId.slice(0, 36)} maxLength={36}
            spellCheck={false} autoComplete="off" aria-invalid={invalidId} aria-describedby={invalidId ? "ai-lookup-error" : undefined}
            className="h-10 rounded-md" />
        </div>
        <Button type="submit" className="h-10 rounded-md">조회</Button>
        {(lookupId || invalidId) && <Link href="/admin/ai-usage" prefetch={false} className={`inline-flex min-h-10 items-center rounded px-2 text-sm underline underline-offset-4 ${focus}`}>전체 조회</Link>}
        {invalidId && <p id="ai-lookup-error" role="alert" className="w-full text-sm text-[var(--danger)]">36자리 ID를 입력해 주세요.</p>}
      </form>

      {!lookupId && !invalidId && (
        <section className="space-y-3" aria-labelledby="ai-summary-title">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            <h2 id="ai-summary-title" className="text-lg font-semibold">기간별 집계</h2>
            <nav aria-label="집계 기간" className="flex flex-wrap gap-2">
              {periods.map((period) => (
                <Link key={period} href={`/admin/ai-usage?days=${period}`} prefetch={false}
                  aria-current={days === period ? "page" : undefined}
                  className={`inline-flex min-h-10 items-center rounded-md border px-3 text-sm ${focus} ${days === period ? "border-[var(--accent)] bg-accent/10 font-semibold text-[var(--accent)]" : "border-[var(--border)] hover:bg-[var(--surface-2)]"}`}>
                  {period === 1 ? "24시간" : `${period}일`}
                </Link>
              ))}
            </nav>
          </div>
          {summary?.error ? <p role="alert" className="text-sm text-[var(--danger)]">기간 집계를 불러오지 못했습니다.</p>
            : summaryRows.length ? <UsageSummary rows={summaryRows} />
            : <p className="text-sm text-[var(--muted)]">이 기간에 기록된 AI 호출이 없습니다.</p>}
        </section>
      )}

      {!invalidId && (
        <section className="space-y-3" aria-labelledby="ai-events-title">
          <div>
            <h2 id="ai-events-title" className="text-lg font-semibold">{lookupId ? "ID와 연결된 호출" : "최근 호출"}</h2>
            <p className="text-sm text-[var(--muted)]">최신 {numberLabel(rowLimit)}건까지 표시합니다. 시각은 한국 표준시입니다.</p>
          </div>
          {recent?.error ? <p role="alert" className="text-sm text-[var(--danger)]">호출 기록을 불러오지 못했습니다.</p>
            : recent?.data?.length ? <ul className="space-y-3">{recent.data.map((event) => <CallDetail key={event.id} event={event} />)}</ul>
            : <p className="text-sm text-[var(--muted)]">표시할 호출 기록이 없습니다.</p>}
        </section>
      )}
    </main>
  );
}

type DetailItem = [string, React.ReactNode];

function DetailList({ title, items }: { title: string; items: DetailItem[] }) {
  return (
    <section className="min-w-0 space-y-2">
      <h3 className="font-semibold">{title}</h3>
      {items.length ? (
        <dl className="space-y-2">
          {items.map(([label, value]) => (
            <div key={label} className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-2">
              <dt className="text-[var(--muted)]">{label}</dt>
              <dd className="min-w-0 break-all tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      ) : <p className="text-[var(--muted)]">기록 없음</p>}
    </section>
  );
}

function CallDetail({ event }: { event: CallEvent }) {
  const breakdown: [string, Numeric][] = [
    ["텍스트 입력", event.input_text_tokens],
    ["이미지 입력", event.input_image_tokens],
    ["텍스트 출력", event.output_text_tokens],
    ["이미지 출력", event.output_image_tokens],
    ["캐시 적중 입력", event.cached_input_tokens],
    ["캐시 쓰기 입력", event.cache_write_input_tokens],
    ["추론 출력", event.reasoning_tokens],
  ];
  const identifiers: DetailItem[] = [
    ["추적 ID", <Link key="trace" prefetch={false} href={`/admin/ai-usage?id=${event.trace_id}`}
      className={`rounded underline underline-offset-4 ${focus}`}>{event.trace_id}</Link>],
  ];
  if (event.generation_id && event.generation_id !== event.trace_id) {
    identifiers.push(["생성 작업 ID", <Link key="generation" prefetch={false} href={`/admin/ai-usage?id=${event.generation_id}`}
      className={`rounded underline underline-offset-4 ${focus}`}>{event.generation_id}</Link>]);
  }
  if (event.provider_request_id) identifiers.push(["공급자 요청 ID", event.provider_request_id]);
  if (event.rate_version) identifiers.push(["단가 버전", event.rate_version]);
  if (event.error_code) identifiers.push(["오류 코드", event.error_code]);

  return (
    <li className="min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface)]">
      <details className="min-w-0">
        <summary className={`cursor-pointer rounded-lg p-4 text-sm ${focus}`}>
          <span className="inline-flex max-w-[calc(100%-1rem)] flex-wrap items-baseline gap-x-4 gap-y-2 align-middle">
            <strong>{operationNames[event.operation] ?? event.operation}</strong>
            <span className="break-all text-[var(--muted)]">{event.provider} / {event.model}</span>
            <span className={event.status === "error" ? "font-semibold text-[var(--danger)]" : "font-semibold"}>
              {event.status === "error" ? "실패" : "성공"}
            </span>
            <span>추정 비용 {costLabel(event.cost_usd)}</span>
            <time dateTime={event.occurred_at} className="text-[var(--muted)]">{timestamp.format(new Date(event.occurred_at))}</time>
          </span>
        </summary>
        <div className="grid min-w-0 gap-4 border-t border-[var(--border)] p-4 text-sm sm:grid-cols-2">
          <DetailList title="토큰과 소요 시간" items={[
            ["입력 / 출력 / 합계", `${numberLabel(event.input_tokens)} / ${numberLabel(event.output_tokens)} / ${numberLabel(event.total_tokens)}`],
            ...breakdown.flatMap(([label, value]): DetailItem[] => value == null ? [] : [[label, numberLabel(value)]]),
            ["소요 시간", `${numberLabel(event.duration_ms)} ms`],
          ]} />
          <DetailList title="호출 추적" items={identifiers} />
          <DetailList title="입력 메타데이터" items={describeInput(event.input_meta)} />
          <DetailList title="출력 메타데이터" items={describeOutput(event.output_meta)} />
        </div>
      </details>
    </li>
  );
}

function metadataRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function numericMeta(items: DetailItem[], values: Record<string, unknown>, fields: Record<string, string>) {
  for (const [key, label] of Object.entries(fields)) {
    const value = values[key];
    if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) {
      items.push([label, numberLabel(value)]);
    }
  }
}

function enumMeta(items: DetailItem[], label: string, value: unknown, options: readonly string[]) {
  if (typeof value === "string" && options.includes(value)) items.push([label, value]);
}

function byteAndHash(items: DetailItem[], label: string, value: unknown) {
  const { bytes, sha256 } = metadataRecord(value);
  numericMeta(items, { bytes }, { bytes: `${label} (바이트)` });
  if (typeof sha256 === "string" && /^[0-9a-f]{64}$/.test(sha256)) {
    items.push([`${label} SHA-256`, sha256]);
  }
}

function describeInput(value: unknown): DetailItem[] {
  const input = metadataRecord(value);
  const rows: DetailItem[] = [];
  numericMeta(rows, input, { example_count: "RAG 예시 수", width: "요청 너비", height: "요청 높이" });
  enumMeta(rows, "품질", input.quality, ["auto", "low", "medium", "high", "xhigh", "max"]);
  enumMeta(rows, "배경", input.background, ["auto", "opaque", "transparent", "white"]);
  enumMeta(rows, "자산 종류", input.source_kind, ["result", "ref", "render", "saved", "pose", "pose_thumb", "pose-thumb", "production", "experiment", "demo"]);

  if (Array.isArray(input.texts)) {
    input.texts.forEach((entry, index) => byteAndHash(rows, `텍스트 ${index + 1}`, entry));
  }
  if (Array.isArray(input.images)) {
    input.images.forEach((entry, index) => {
      const { bytes, role } = metadataRecord(entry);
      const imageLabel = `이미지 ${index + 1}`;
      numericMeta(rows, { bytes }, { bytes: `${imageLabel} (바이트)` });
      enumMeta(rows, `${imageLabel} 역할`, role, [
        "character_reference", "pose_render", "style_reference", "rag_reference", "reference_photo", "reference_image", "pose_photo",
        "source_image", "backfill_image", "backfill_source", "image",
      ]);
    });
  }
  return rows;
}

function describeOutput(value: unknown): DetailItem[] {
  const output = metadataRecord(value);
  const rows: DetailItem[] = [];
  if (output.type === "image") {
    numericMeta(rows, output, { count: "이미지 수", width: "결과 너비", height: "결과 높이" });
    enumMeta(rows, "파일 형태", output.format, ["png", "jpeg", "webp", "svg", "gif"]);
    enumMeta(rows, "배경", output.background, ["auto", "opaque", "transparent"]);
  }
  if (output.type === "embedding") {
    numericMeta(rows, output, { count: "벡터 수", dimensions: "벡터 차원" });
  }
  if (output.type === "structured_text") {
    enumMeta(rows, "응답 상태", output.status, ["completed", "failed", "incomplete", "cancelled", "queued", "in_progress"]);
    byteAndHash(rows, "응답 텍스트", output.text);
  }
  return rows;
}
