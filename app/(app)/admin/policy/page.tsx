import { notFound } from "next/navigation";
import { isAdmin } from "@/lib/auth/admin";
import { getSessionUser } from "@/lib/supabase/session";
import { serverSupabase } from "@/lib/supabase/server";
import { POLICY_FIELDS, POLICY_GROUPS } from "./fields";
import { PolicyFieldRow } from "./policy-field";
import { EmptyState } from "@/components/ui/empty-state";

export const dynamic = "force-dynamic";

type Change = { key: string; from: number; to: number; by: string; at: string };
type Policy = { values: Record<string, number>; changes: Change[] };
const time = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "medium", timeStyle: "short" });

/** 운영 정책: every value charging and limits read from the database, and who changed what. */
export default async function AdminPolicyPage() {
  if (!isAdmin(await getSessionUser())) notFound();
  const { data, error } = await serverSupabase().rpc("admin_service_policy");
  const policy = data as Policy | null;
  return (
    <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6">
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">운영 정책</h1>
        <p className="text-sm text-[var(--muted)]">저장하면 배포 없이 서버 제한과 화면 안내가 함께 바뀌어요. 약관과 환불 정책의 숫자는 따로 고쳐야 해요.</p>
      </header>
      {error || !policy ? <p role="alert">정책을 불러오지 못했어요. 0031 적용 상태를 확인해 주세요.</p> : <>
        <div className="grid gap-4 lg:grid-cols-2">
          {POLICY_GROUPS.map((group) => (
            <section key={group.title} aria-label={group.title} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5">
              <h2 className="text-sm font-semibold">{group.title}</h2>
              <p className="mt-1 text-xs text-[var(--muted)]">{group.note}</p>
              <div className="mt-2 divide-y divide-[var(--border)]">
                {group.fields.map((field) => typeof policy.values[field.key] === "number"
                  ? <PolicyFieldRow key={`${field.key}:${policy.values[field.key]}`} field={field} current={policy.values[field.key]} /> : null)}
              </div>
            </section>
          ))}
        </div>
        <section aria-labelledby="changes" className="space-y-2">
          <h2 id="changes" className="text-sm font-semibold">최근 변경 {policy.changes.length}건</h2>
          {!policy.changes.length ? <EmptyState>이 화면에서 바꾼 기록이 없어요.</EmptyState> : (
            <div className="overflow-x-auto rounded-lg border border-[var(--border)]">
              <table className="w-full whitespace-nowrap text-left text-sm">
                <thead className="bg-[var(--surface-2)] text-xs text-[var(--muted)]"><tr><th className="p-3">시각</th><th className="p-3">항목</th><th className="p-3">변경</th><th className="p-3">관리자 ID</th></tr></thead>
                <tbody>{policy.changes.map((change) => {
                  const field = POLICY_FIELDS.find((item) => item.key === change.key);
                  return <tr key={`${change.at}${change.key}`} className="border-t border-[var(--border)]">
                    <td className="p-3">{time.format(new Date(change.at))}</td><td className="p-3">{field?.label ?? change.key}</td>
                    <td className="p-3 tabular-nums">{change.from.toLocaleString("ko-KR")} → {change.to.toLocaleString("ko-KR")}{field?.unit}</td>
                    <td className="p-3 font-mono text-xs">{change.by.slice(0, 8)}</td>
                  </tr>;
                })}</tbody>
              </table>
            </div>
          )}
        </section>
      </>}
    </main>
  );
}
