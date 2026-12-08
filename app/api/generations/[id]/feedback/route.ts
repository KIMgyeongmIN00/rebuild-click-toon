import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/supabase/session";
import { serverSupabase } from "@/lib/supabase/server";
import { UUID } from "@/lib/server/feed";
import { feedbackState, isMissingFeedbackSchema, ratingOf } from "@/lib/server/result-feedback";
import { feedbackBodySchema } from "@/lib/ui/result-feedback";
import { FRIENDLY } from "@/lib/ui/friendly-error";
import { logFailure } from "@/lib/server/log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };
const unavailable = () => NextResponse.json({ available: false, rating: null }, { headers: NO_STORE });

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
    const { data, error } = await serverSupabase().rpc("get_generation_feedback", { p_owner: user.id, p_generation: id });
    if (error) {
      if (isMissingFeedbackSchema(error)) return unavailable();
      throw error;
    }
    const state = feedbackState(data);
    if (!state) throw new Error("unexpected feedback state");
    if (state === "not_found") return NextResponse.json({ error: "not found" }, { status: 404 });
    if (state === "not_eligible") return unavailable();
    return NextResponse.json({ available: true, rating: ratingOf(state) }, { headers: NO_STORE });
  } catch (error) {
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
    const parsed = feedbackBodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: FRIENDLY.badRequest }, { status: 400 });
    const { data, error } = await serverSupabase().rpc("set_generation_feedback", {
      p_owner: user.id, p_generation: id, p_rating: parsed.data.rating,
    });
    if (error) {
      if (isMissingFeedbackSchema(error)) return NextResponse.json({ error: FRIENDLY.feedbackSave }, { status: 503 });
      throw error;
    }
    const state = feedbackState(data);
    if (!state) throw new Error("unexpected feedback state");
    if (state === "not_found" || state === "not_eligible") return NextResponse.json({ error: "not found" }, { status: 404 });
    return NextResponse.json({ rating: ratingOf(state) }, { headers: NO_STORE });
  } catch (error) {
    logFailure("generations feedback", error);
    return NextResponse.json({ error: FRIENDLY.feedbackSave }, { status: 500 });
  }
}
