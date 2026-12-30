import { NextResponse } from "next/server";
import { hasRequiredAgreements } from "@/lib/legal/agreements";
import { getSessionUser } from "@/lib/supabase/session";
import { serverSupabase } from "@/lib/supabase/server";
import { UUID } from "@/lib/server/feed";
import { isMissingFeedbackSchema, ratingOf, readGenerationFeedback, writeGenerationFeedback } from "@/lib/server/result-feedback";
import { FEEDBACK_PROMPT_EVERY, generationFeedbackBodySchema } from "@/lib/ui/result-feedback";
import { FRIENDLY } from "@/lib/ui/friendly-error";
import { logFailure } from "@/lib/server/log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };
const unavailable = () => NextResponse.json({ available: false, rating: null, reason: null }, { headers: NO_STORE });

/**
 * My rating of one of my pose generations (작업실 결과 화면 and 내 작품 share it).
 * `available` is false for concept art, demo results, unfinished jobs and before 0021.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    const { id } = await params;
    if (!UUID.test(id)) return NextResponse.json({ error: "not found" }, { status: 404 });
    const { state, reason } = await readGenerationFeedback(user.id, id);
    if (state === "not_found") return NextResponse.json({ error: "not found" }, { status: 404 });
    if (state === "not_eligible") return unavailable();
    return NextResponse.json({ available: true, rating: ratingOf(state), reason }, { headers: NO_STORE });
  } catch (error) {
    if (isMissingFeedbackSchema(error as { code?: string })) return unavailable();
    logFailure("generations feedback", error);
    return NextResponse.json({ error: FRIENDLY.internal }, { status: 500 });
  }
}

/** Sets ("good" | "bad") or cancels (null) the rating. Retrieval use is the server's own record. */
export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    const { id } = await params;
    if (!UUID.test(id)) return NextResponse.json({ error: "not found" }, { status: 404 });
    const parsed = generationFeedbackBodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: FRIENDLY.badRequest }, { status: 400 });
    const { rating, reason = null, surface = "works" } = parsed.data;
    const saved = await writeGenerationFeedback(user.id, id, rating, reason, surface);
    const { state } = saved;
    if (state === "not_found" || state === "not_eligible") return NextResponse.json({ error: "not found" }, { status: 404 });
    return NextResponse.json({ rating: ratingOf(state), reason: saved.reason }, { headers: NO_STORE });
  } catch (error) {
    if (isMissingFeedbackSchema(error as { code?: string })) return NextResponse.json({ error: FRIENDLY.feedbackSave }, { status: 503 });
    logFailure("generations feedback", error);
    return NextResponse.json({ error: FRIENDLY.feedbackSave }, { status: 500 });
  }
}

/** Should the workshop's popup ask about this fresh result? The database decides and remembers that it asked. */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    if (!hasRequiredAgreements(user.user_metadata)) return NextResponse.json({ error: FRIENDLY.agreementsRequired, code: "AGREEMENTS_REQUIRED" }, { status: 403 });
    const { id } = await params;
    if (!UUID.test(id)) return NextResponse.json({ error: "not found" }, { status: 404 });
    const { data, error } = await serverSupabase().rpc("offer_generation_feedback", { p_owner: user.id, p_generation: id, p_every: FEEDBACK_PROMPT_EVERY });
    if (error && !isMissingFeedbackSchema(error)) throw error;
    if (!error && data === null) return NextResponse.json({ error: "not found" }, { status: 404 });
    return NextResponse.json({ ask: !error && data === true }, { headers: NO_STORE });
  } catch (error) {
    logFailure("generations feedback offer", error);
    return NextResponse.json({ ask: false }, { headers: NO_STORE });
  }
}
