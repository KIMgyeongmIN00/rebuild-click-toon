import { notFound } from "next/navigation";
import { isAdmin } from "@/lib/auth/admin";
import { getSessionUser } from "@/lib/supabase/session";
import { serverSupabase } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function AdminGenerationsPage() {
  const user = await getSessionUser();
  if (!isAdmin(user)) notFound();

  // Never include prompts, image URLs, email addresses or unredacted errors.
  const response = await serverSupabase().from("generations")
    .select("id,status,provider,kind,model,created_at,updated_at,attempts")
    .order("created_at", { ascending: false }).limit(100);

  return (
    <main className="mx-auto max-w-6xl space-y-6 p-6">
      <div><h1 className="text-2xl font-semibold">생성 작업 현황</h1>
        <p className="mt-2 text-sm text-[var(--muted)]">최근 100개 작업 · 새로고침 시 갱신됩니다.</p></div>
      {response.error ? <p role="alert">작업 현황을 불러오지 못했습니다.</p> : (
        <div className="overflow-x-auto rounded-2xl border border-[var(--border)]">
          <table className="w-full text-left text-sm">
            <thead><tr><th className="p-3">작업 ID</th><th>상태</th><th>종류</th><th>제공사 / 모델</th><th>시도</th><th>생성 시각</th><th>최종 변경</th></tr></thead>
            <tbody>{(response.data ?? []).map((row) => <tr key={row.id} className="border-t border-[var(--border)]">
              <td className="p-3 font-mono text-xs">{row.id}</td><td>{row.status}</td><td>{row.kind}</td>
              <td>{row.provider} / {row.model ?? "미확인"}</td><td>{row.attempts ?? "—"}</td>
              <td>{row.created_at}</td><td>{row.updated_at}</td>
            </tr>)}</tbody>
          </table>
          {!response.data?.length && !response.error && <p className="p-4">생성 작업이 없습니다.</p>}
        </div>
      )}
    </main>
  );
}
