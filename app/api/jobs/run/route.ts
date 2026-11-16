import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { serverSupabase } from "@/lib/supabase/server";
import { markDone, markFailed, markProcessing } from "@/lib/generation/finalize";
import { recordProviderAudit } from "@/lib/generation/provider-audit";
import { runGeneration } from "@/lib/generation/run";
import { QSTASH_MAX_RETRIES, QSTASH_RUN_PATH, qstashConfigured, verifyQstashRequest } from "@/lib/jobs/qstash";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({ generationId: z.string().uuid() }).strict();

/**
 * QStash delivery of one generation job (lib/jobs/qstash.ts). Replaces the
 * Trigger.dev task: the app runs the provider call itself and is still the
 * only writer of the generations row.
 *
 * Responses steer QStash: 2xx ends delivery, anything else is retried.
 * A failed non-final attempt answers 500 so QStash retries; the final
 * attempt records the failure (and its refund) and answers 200.
 */
export async function POST(req: NextRequest) {
  if (!qstashConfigured()) {
    return NextResponse.json({ error: "QStash가 설정되지 않았습니다." }, { status: 503 });
  }
  const rawBody = await req.text();
  const origin = process.env.APP_URL ?? req.nextUrl.origin;
  const verified = await verifyQstashRequest({
    signature: req.headers.get("upstash-signature"),
    body: rawBody,
    url: `${origin}${QSTASH_RUN_PATH}`,
  });
  if (!verified) return NextResponse.json({ error: "invalid signature" }, { status: 401 });

  let generationId: string;
  try {
    generationId = bodySchema.parse(JSON.parse(rawBody)).generationId;
  } catch {
    // A signed but malformed message cannot succeed on retry.
    console.error("[jobs run] malformed message");
    return NextResponse.json({ error: "invalid body" }, { status: 200 });
  }

  const retried = Number(req.headers.get("upstash-retried") ?? "0");
  const finalAttempt = !Number.isFinite(retried) || retried >= QSTASH_MAX_RETRIES;

  try {
    // queued -> processing claims the job. A retry finds the row still
    // processing after its failed attempt and resumes it; a finished row
    // (done/failed) or a duplicate first delivery does nothing.
    let claimed = await markProcessing(generationId);
    if (!claimed && retried > 0) {
      const { data, error } = await serverSupabase().from("generations").select("status").eq("id", generationId).maybeSingle();
      if (error) throw error;
      claimed = data?.status === "processing";
    }
    if (!claimed) return NextResponse.json({ ok: true, skipped: true });
  } catch (error) {
    console.error("[jobs run] claim failed", { generationId, error });
    return NextResponse.json({ error: "claim failed" }, { status: 500 });
  }

  let result;
  try {
    result = await runGeneration(generationId);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("[jobs run] generation failed", { generationId, retried, finalAttempt, message });
    if (!finalAttempt) return NextResponse.json({ error: "generation failed; retrying" }, { status: 500 });
    try {
      await markFailed(generationId, message);
    } catch (finalizeError) {
      // The backstop reaper fails and refunds rows left processing.
      console.error("[jobs run] markFailed failed", { generationId, finalizeError });
    }
    return NextResponse.json({ ok: false, failed: true });
  }

  try {
    await markDone(generationId, result);
  } catch (error) {
    // The image is stored but the row is not updated. Retrying would pay for
    // a second provider call, so stop here: the row stays processing and the
    // backstop reaper fails and refunds it later.
    console.error("[jobs run] markDone failed after a successful generation", { generationId, resultPath: result.resultPath, error });
    return NextResponse.json({ ok: false, finalizeFailed: true });
  }
  // Audit failure must not turn a completed generation into a retried provider request.
  try {
    await recordProviderAudit(generationId, result.audit);
  } catch {
    console.error("[generation provider audit] write failed", { generationId });
  }
  return NextResponse.json({ ok: true });
}
