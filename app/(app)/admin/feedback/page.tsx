import Link from "next/link";
import { notFound } from "next/navigation";
import { isAdmin } from "@/lib/auth/admin";
import { serverSupabase } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session";
import { isMissingFeedbackSchema } from "@/lib/server/result-feedback";

export const dynamic = "force-dynamic";
export const metadata = { title: "결과 피드백" };

const periods = [7, 30, 90] as const;
/** Below this many ratings a group's ratio is shown as a hint only. */
const SMALL_SAMPLE = 30;
const count = new Intl.NumberFormat("ko-KR");
const focus = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50";

const TARGETS = [
  { id: "generation", name: "이미지 생성" },
  { id: "photo_pose", name: "사진 → 포즈 분석" },
] as const;
const GROUPS = [
  { id: "used", name: "검색 결과 사용", hint: "검색한 예시나 참고 이미지가 결과에 들어감" },
  { id: "not_used", name: "검색했지만 미사용", hint: "검색은 켜져 있었지만 기준을 넘는 예시가 없었음" },
  { id: "off", name: "검색 꺼짐", hint: "검색 스위치가 모두 꺼져 있었음" },
  { id: "unknown", name: "알 수 없음", hint: "기록 이전의 결과" },
] as const;

type Row = { target: string; rag_group: string; results: number | string; rated: number | string; good: number | string; bad: number | string };

const percent = (part: number, whole: number) => whole ? `${Math.round((part / whole) * 100)}%` : "—";

/** Ratings by result type and by whether retrieval fed the result. No member data is read. */
export default async function AdminFeedbackPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!isAdmin(await getSessionUser())) notFound();
  const params = await searchParams;
  const days = periods.find((period) => String(period) === params.days) ?? 30;
  const now = new Date();
  const from = new Date(now.getTime() - days * 86_400_000).toISOString();
  const { data, error } = await serverSupabase().rpc("result_feedback_summary", { p_from: from, p_to: now.toISOString() });
  const rows = Array.isArray(data) ? data as Row[] : [];
  const find = (target: string, group: string) => rows.find((row) => row.target === target && row.rag_group === group);

  return (
    <main className="mx-auto min-w-0 max-w-6xl space-y-8 px-4 py-6 sm:px-6">
      <header className="space-y-2">
        <Link href="/admin/ai-usage" prefetch={false} className={`inline-block rounded text-sm underline underline-offset-4 ${focus}`}>AI 사용량</Link>
        <h1 className="text-2xl font-semibold tracking-tight">결과 피드백</h1>
        <p className="text-sm text-[var(--muted)]">
          결과마다 받은 &quot;마음에 들어요 / 아쉬워요&quot;를 검색(RAG) 사용 여부별로 나눴습니다. 검색 사용 여부는 서버가 결과를 만들 때 기록한 값입니다.
          비율은 평가한 결과 중의 비율이고, 평가가 {SMALL_SAMPLE}건 미만인 묶음은 결론을 내리기에 표본이 적습니다.
        </p>
      </header>

      <nav aria-label="집계 기간" className="flex flex-wrap gap-2">
        {periods.map((period) => (
          <Link key={period} href={`/admin/feedback?days=${period}`} prefetch={false} aria-current={days === period ? "page" : undefined}
            className={`inline-flex min-h-10 items-center rounded-md border px-3 text-sm ${focus} ${days === period ? "border-[var(--accent)] bg-accent/10 font-semibold text-[var(--accent)] ring-1 ring-[var(--accent)]" : "border-[var(--border)] hover:bg-[var(--surface-2)]"}`}>
            최근 {period}일
          </Link>
        ))}
      </nav>

      {error ? (
        <p role="alert" className="text-sm text-[var(--danger)]">
          {isMissingFeedbackSchema(error) ? "결과 피드백 마이그레이션(0021)이 아직 적용되지 않았습니다." : "집계를 불러오지 못했습니다."}
        </p>
      ) : TARGETS.map((target) => (
        <section key={target.id} className="space-y-3" aria-labelledby={`feedback-${target.id}`}>
          <h2 id={`feedback-${target.id}`} className="text-lg font-semibold">{target.name}</h2>
          <div className={`overflow-x-auto rounded-lg border border-[var(--border)] bg-[var(--surface)] ${focus}`} role="region" aria-label={`${target.name} 피드백 표`} tabIndex={0}>
            <table className="w-full min-w-max text-left text-sm tabular-nums">
              <thead className="bg-[var(--surface-2)]">
                <tr>{["검색 사용", "결과 수", "평가 수 (응답률)", "마음에 들어요", "아쉬워요"].map((label) => (
                  <th key={label} scope="col" className="px-4 py-3 font-semibold">{label}</th>
                ))}</tr>
              </thead>
              <tbody>
                {GROUPS.map((group) => {
                  const row = find(target.id, group.id);
                  const results = Number(row?.results ?? 0), rated = Number(row?.rated ?? 0);
                  const good = Number(row?.good ?? 0), bad = Number(row?.bad ?? 0);
                  const small = rated < SMALL_SAMPLE;
                  return (
                    <tr key={group.id} className="border-t border-[var(--border)]">
                      <th scope="row" className="px-4 py-3 font-medium">
                        {group.name}
                        <span className="block text-xs font-normal text-[var(--muted)]">{group.hint}</span>
                      </th>
                      <td className="px-4 py-3">{count.format(results)}</td>
                      <td className="px-4 py-3">
                        {count.format(rated)} ({percent(rated, results)})
                        {rated > 0 && small && <span className="block text-xs text-[var(--muted)]">표본 적음</span>}
                      </td>
                      <td className="px-4 py-3">{count.format(good)}건 <span className={small ? "text-[var(--muted)]" : "font-semibold"}>{percent(good, rated)}</span></td>
                      <td className="px-4 py-3">{count.format(bad)}건 <span className={small ? "text-[var(--muted)]" : "font-semibold"}>{percent(bad, rated)}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </main>
  );
}
