import { notFound } from "next/navigation";
import { z } from "zod";
import { isAdmin } from "@/lib/auth/admin";
import { serverSupabase } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session";
import { isMissingFeedbackSchema } from "@/lib/server/result-feedback";
import { BAD_REASONS, FEEDBACK_SURFACES, REASON_LABELS } from "@/lib/ui/result-feedback";
import { SURVEY_REASONS, SURVEY_REASON_LABELS, SURVEY_SCORES } from "@/lib/ui/service-survey";
import { ButtonLink } from "@/components/ui/button";
import { choice } from "@/lib/ui/selected";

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

const SURFACE_NAMES = { popup: "평가 창", toolbar: "작업실 버튼", works: "내 작품" };
const counts = z.record(z.string(), z.number());
const reasonsSchema = z.object({ reasons: counts, surfaces: counts, prompted: z.number(), answered: z.number() });
const surveySchema = z.object({
  answers: z.number(), average: z.number().nullable(), scores: counts, reasons: counts, devices: counts, shown: z.number(), closed: z.number(),
  opinions: z.array(z.object({ score: z.number(), other: z.string().nullable(), opinion: z.string().nullable(), works: z.number(), days: z.number(), at: z.string() })),
});
/** Most frequent first; "이유 없음" is a rating left without a reason. */
function reasonRows(reasons: Record<string, number>): [string, number, number][] {
  const total = Object.values(reasons).reduce((sum, n) => sum + n, 0);
  const rows = [...BAD_REASONS.map((id): [string, number, number] => [REASON_LABELS[id], reasons[id] ?? 0, total])].sort((a, b) => b[1] - a[1]);
  return [...rows, ["이유 없음", reasons.none ?? 0, total]];
}

type Row = { target: string; rag_group: string; results: number | string; rated: number | string; good: number | string; bad: number | string };

const percent = (part: number, whole: number) => whole ? `${Math.round((part / whole) * 100)}%` : "—";

/** Ratings by result type and by whether retrieval fed the result. No member data is read. */
export default async function AdminFeedbackPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!isAdmin(await getSessionUser())) notFound();
  const params = await searchParams;
  const days = periods.find((period) => String(period) === params.days) ?? 30;
  const now = new Date();
  const from = new Date(now.getTime() - days * 86_400_000).toISOString();
  const period = { p_from: from, p_to: now.toISOString() };
  const [{ data, error }, reasonAnswer, surveyAnswer] = await Promise.all([
    serverSupabase().rpc("result_feedback_summary", period), serverSupabase().rpc("result_feedback_reason_summary", period),
    serverSupabase().rpc("service_survey_summary", period),
  ]);
  const details = reasonsSchema.safeParse(reasonAnswer.data);
  const survey = surveySchema.safeParse(surveyAnswer.data);
  const rows = Array.isArray(data) ? data as Row[] : [];
  const find = (target: string, group: string) => rows.find((row) => row.target === target && row.rag_group === group);

  return (
    <main className="mx-auto min-w-0 max-w-6xl space-y-8 px-4 py-6 sm:px-6">
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">결과 피드백</h1>
        <p className="text-sm text-[var(--muted)]">
          결과마다 받은 &quot;마음에 들어요 / 아쉬워요&quot;를 검색(RAG) 사용 여부별로 나눴습니다. 검색 사용 여부는 서버가 결과를 만들 때 기록한 값입니다.
          비율은 평가한 결과 중의 비율이고, 평가가 {SMALL_SAMPLE}건 미만인 묶음은 결론을 내리기에 표본이 적습니다.
        </p>
      </header>

      <nav aria-label="집계 기간" className="flex flex-wrap gap-2">
        {periods.map((period) => (
          <ButtonLink variant="outline" size="lg" key={period} href={`/admin/feedback?days=${period}`} prefetch={false} aria-current={days === period ? "page" : undefined}
            className={`px-3 ${choice(days === period)}`}>
            최근 {period}일
          </ButtonLink>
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

      <section className="space-y-3" aria-labelledby="feedback-reasons">
        <h2 id="feedback-reasons" className="text-lg font-semibold">아쉬운 이유</h2>
        {!details.success ? (
          <p className="text-sm text-[var(--muted)]">
            {isMissingFeedbackSchema(reasonAnswer.error) ? "평가 이유 마이그레이션(0033)이 아직 적용되지 않았습니다." : "이유 집계를 불러오지 못했습니다."}
          </p>
        ) : <>
          <p className="text-sm text-[var(--muted)]">
            평가 창을 띄운 그림 {count.format(details.data.prompted)}장 중 {count.format(details.data.answered)}장이 평가를 받았습니다 ({percent(details.data.answered, details.data.prompted)}).
            {" "}평가한 곳: {FEEDBACK_SURFACES.map((id) => `${SURFACE_NAMES[id]} ${count.format(details.data.surfaces[id] ?? 0)}건`).join(" · ")}
          </p>
          <div className={`overflow-x-auto rounded-lg border border-[var(--border)] bg-[var(--surface)] ${focus}`} role="region" aria-label="아쉬운 이유 표" tabIndex={0}>
            <table className="w-full min-w-max text-left text-sm tabular-nums">
              <thead className="bg-[var(--surface-2)]"><tr>{["이유", "건수", "비율"].map((label) => <th key={label} scope="col" className="px-4 py-3 font-semibold">{label}</th>)}</tr></thead>
              <tbody>
                {reasonRows(details.data.reasons).map(([label, n, total]) => (
                  <tr key={label} className="border-t border-[var(--border)]">
                    <th scope="row" className="px-4 py-3 font-medium">{label}</th>
                    <td className="px-4 py-3">{count.format(n)}</td>
                    <td className="px-4 py-3">{percent(n, total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>}
      </section>

      <section className="space-y-3" aria-labelledby="feedback-survey">
        <h2 id="feedback-survey" className="text-lg font-semibold">서비스 만족도</h2>
        {!survey.success ? (
          <p className="text-sm text-[var(--muted)]">
            {isMissingFeedbackSchema(surveyAnswer.error) ? "만족도 조사 마이그레이션(0035)이 아직 적용되지 않았습니다." : "만족도 집계를 불러오지 못했습니다."}
          </p>
        ) : <>
          <p className="text-sm">
            평균 <b className="font-semibold">{survey.data.average?.toFixed(2) ?? "—"}</b> / 5 · 응답 {count.format(survey.data.answers)}건 (PC {count.format(survey.data.devices.pc ?? 0)} · 모바일 {count.format(survey.data.devices.mobile ?? 0)})
            {" "}· {SURVEY_SCORES.map((score) => `${score}점 ${count.format(survey.data.scores[score] ?? 0)}`).join(" · ")}
          </p>
          <p className="text-sm text-[var(--muted)]">지금까지 홈에서 {count.format(survey.data.shown)}번 띄웠고, 한 번이라도 닫은 회원은 {count.format(survey.data.closed)}명입니다.</p>
          <ol className="list-inside list-decimal text-sm">
            {[...SURVEY_REASONS].sort((a, b) => (survey.data.reasons[b] ?? 0) - (survey.data.reasons[a] ?? 0)).map((reason) => (
              <li key={reason} className="py-1">{SURVEY_REASON_LABELS[reason]} <span className="text-[var(--muted)]">{count.format(survey.data.reasons[reason] ?? 0)}건</span></li>
            ))}
          </ol>
          {survey.data.opinions.length > 0 && (
            <ul aria-label="최근 의견" className="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)] bg-[var(--surface)]">
              {survey.data.opinions.map((item) => (
                <li key={item.at} className="space-y-1 p-4 text-sm">
                  <p className="whitespace-pre-wrap break-words">{[item.other && `[기타] ${item.other}`, item.opinion].filter(Boolean).join("\n")}</p>
                  <p className="text-xs text-[var(--muted)]">{item.score}점 · 그림 {count.format(item.works)}장 · 가입 {count.format(item.days)}일째 · {new Date(item.at).toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul" })}</p>
                </li>
              ))}
            </ul>
          )}
        </>}
      </section>
    </main>
  );
}
