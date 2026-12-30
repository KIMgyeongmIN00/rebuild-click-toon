import { NextResponse } from "next/server";
import { hasRequiredAgreements } from "@/lib/legal/agreements";
import { getSessionUser } from "@/lib/supabase/session";
import { serverSupabase } from "@/lib/supabase/server";
import { isMissingFeedbackSchema as isMissingFunction } from "@/lib/server/result-feedback";
import { surveyBodySchema } from "@/lib/ui/service-survey";
import { FRIENDLY } from "@/lib/ui/friendly-error";
import { logFailure } from "@/lib/server/log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };
const unauthorized = () => NextResponse.json({ error: "unauthorized" }, { status: 401 });

/** Should the home ask me now? The database decides and remembers that it asked (bootstrap/0035). */
export async function POST() {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  if (!hasRequiredAgreements(user.user_metadata)) return NextResponse.json({ error: FRIENDLY.agreementsRequired, code: "AGREEMENTS_REQUIRED" }, { status: 403 });
  const { data, error } = await serverSupabase().rpc("offer_service_survey", { p_owner: user.id });
  if (error && !isMissingFunction(error)) logFailure("survey offer", error);
  return NextResponse.json({ ask: !error && data === true }, { headers: NO_STORE });
}

/** My answer. The number of pictures and the days since signing up are counted by the database. */
export async function PUT(req: Request) {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  const parsed = surveyBodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: FRIENDLY.badRequest }, { status: 400 });
  const { from, score, reasons, other, opinion, device } = parsed.data;
  const { data, error } = await serverSupabase().rpc("submit_service_survey", {
    p_owner: user.id, p_from: from, p_score: score, p_reasons: [...new Set(reasons)], p_other: reasons.includes("other") ? other : "", p_opinion: opinion, p_device: device,
  });
  if (error) {
    if (!isMissingFunction(error)) logFailure("survey answer", error);
    return NextResponse.json({ error: FRIENDLY.surveySave }, { status: isMissingFunction(error) ? 503 : 500 });
  }
  if (data !== true) return NextResponse.json({ error: FRIENDLY.surveyLimit }, { status: 429 });
  return NextResponse.json({ saved: true }, { headers: NO_STORE });
}

/** "나중에 할게요" on the card that opened by itself. */
export async function DELETE() {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  const { error } = await serverSupabase().rpc("close_service_survey", { p_owner: user.id });
  if (error && !isMissingFunction(error)) logFailure("survey close", error);
  return NextResponse.json({ closed: !error }, { headers: NO_STORE });
}
