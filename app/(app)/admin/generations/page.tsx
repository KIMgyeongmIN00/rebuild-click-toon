import Link from "next/link";
import { notFound } from "next/navigation";
import { isAdmin } from "@/lib/auth/admin";
import { getSessionUser } from "@/lib/supabase/session";
import { serverSupabase } from "@/lib/supabase/server";
import { estimateKnownCostUsd, RATE_VERSION } from "@/lib/generation/estimated-cost";

export const dynamic = "force-dynamic";

export default async function AdminGenerationsPage() {
  const user = await getSessionUser();
  if (!isAdmin(user)) notFound();

  // Never include prompts, image URLs, email addresses or unredacted errors.
  const db = serverSupabase();
  const response = await db.from("generations")
    .select("id,status,provider,kind,model,created_at,updated_at,attempts")
    .order("created_at", { ascending: false }).limit(100);
  const ids = (response.data ?? []).map((row) => row.id);
  const audits = ids.length ? await db.from("generation_provider_audit")
    .select("generation_id,model,duration_ms,total_tokens,input_text_tokens,input_image_tokens,output_text_tokens,output_image_tokens")
    .in("generation_id", ids) : { data: [], error: null };
  const byId = new Map((audits.data ?? []).map((audit) => [audit.generation_id, audit]));

  return (
    <main className="mx-auto max-w-6xl space-y-6 p-6">
      <div><h1 className="text-2xl font-semibold">생성 작업 현황</h1>
        <p className="mt-2 text-sm text-[var(--muted)]">최근 100개 작업 · 새로고침 시 갱신됩니다. 비용은 보고된 토큰의 부분 추정치이며 청구액이 아닙니다. 기준: {RATE_VERSION}</p>
        <Link prefetch={false} href="/admin/ai-usage" className="mt-3 inline-flex min-h-10 items-center rounded text-sm underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50">AI 사용량 보기</Link>
      </div>
      {audits.error && <p role="status">사용량 기록을 불러오지 못했습니다. 마이그레이션 상태를 확인해 주세요.</p>}
      {response.error ? <p role="alert">작업 현황을 불러오지 못했습니다.</p> : (
        <div className="overflow-x-auto rounded-2xl border border-[var(--border)]">
          <table className="w-full text-left text-sm">
            <thead><tr><th className="p-3">작업 ID</th><th>상태</th><th>종류</th><th>제공사 / 모델</th><th>시도</th><th>토큰</th><th>부분 비용</th><th>생성 시각</th><th>최종 변경</th></tr></thead>
            <tbody>{(response.data ?? []).map((row) => {
              const audit = byId.get(row.id);
              const estimate = audit ? estimateKnownCostUsd(audit.model, {
                inputTextTokens: audit.input_text_tokens, inputImageTokens: audit.input_image_tokens,
                outputTextTokens: audit.output_text_tokens, outputImageTokens: audit.output_image_tokens,
                totalTokens: audit.total_tokens,
              }) : null;
              return <tr key={row.id} className="border-t border-[var(--border)]">
              <td className="p-3 font-mono text-xs"><Link prefetch={false} href={`/admin/ai-usage?id=${row.id}`} className="rounded underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50">{row.id}</Link></td><td>{row.status}</td><td>{row.kind}</td>
              <td>{row.provider} / {row.model ?? "미확인"}</td><td>{row.attempts ?? "—"}</td>
              <td>{audit?.total_tokens ?? "미확인"}</td><td>{estimate == null ? "미확인" : `약 $${estimate.toFixed(5)}`}</td>
              <td>{row.created_at}</td><td>{row.updated_at}</td>
            </tr>; })}</tbody>
          </table>
          {!response.data?.length && !response.error && <p className="p-4">생성 작업이 없습니다.</p>}
        </div>
      )}
    </main>
  );
}
