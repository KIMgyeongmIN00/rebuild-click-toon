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

/**
 * Sets ("good" | "bad") or cancels (null) my rating of one photo analysis. The id is the
 * `feedbackId` the analysis answered with; someone else's id is not found.
 */
export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    const { id } = await params;
    if (!UUID.test(id)) return NextResponse.json({ error: "not found" }, { status: 404 });
    const parsed = feedbackBodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: FRIENDLY.badRequest }, { status: 400 });
    const { data, error } = await serverSupabase().rpc("set_photo_pose_feedback", {
      p_owner: user.id, p_id: id, p_rating: parsed.data.rating,
    });
    if (error) {
      if (isMissingFeedbackSchema(error)) return NextResponse.json({ error: FRIENDLY.feedbackSave }, { status: 503 });
      throw error;
    }
    const state = feedbackState(data);
    if (!state) throw new Error("unexpected feedback state");
    if (state === "not_found" || state === "not_eligible") return NextResponse.json({ error: "not found" }, { status: 404 });
    return NextResponse.json({ rating: ratingOf(state) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    logFailure("reference-pose feedback", error);
    return NextResponse.json({ error: FRIENDLY.feedbackSave }, { status: 500 });
  }
}
