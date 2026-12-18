import { serverSupabase } from "@/lib/supabase/server";
import { trackGenerationOutcome } from "@/lib/analytics/generation";

// 실패와 차감 반환은 DB 함수 한 번으로 확정한다. 전이한 행만 분석 이벤트를 보낸다.
const now = () => new Date().toISOString();

// queued → processing. 이미 누군가 가져갔으면 false(중복 처리 방지).
export async function markProcessing(generationId: string): Promise<boolean> {
  const sb = serverSupabase();
  const { data, error } = await sb
    .from("generations")
    .update({ status: "processing", updated_at: now() })
    .eq("id", generationId)
    .eq("status", "queued")
    .select("id")
    .maybeSingle();
  if (error) throw error;
  return !!data;
}

export async function markDone(
  generationId: string,
  out: { resultPath: string; model: string; prompt: string },
): Promise<void> {
  const sb = serverSupabase();
  const { data, error } = await sb
    .from("generations")
    .update({
      status: "done",
      result_path: out.resultPath,
      model: out.model,
      prompt: out.prompt,
      error_message: null,
      updated_at: now(),
    })
    .eq("id", generationId)
    .in("status", ["queued", "processing"])
    .select("id,owner,kind,provider,created_at,updated_at"); // 종료 상태면 무시(멱등)
  if (error) throw error;
  for (const row of data ?? []) await trackGenerationOutcome(row, "done", out.model === "demo");
}

export async function markFailed(
  generationId: string,
  message: string,
  isDemo = false,
  attemptId?: string,
): Promise<void> {
  const { data, error } = await serverSupabase().rpc("fail_generation_atomic", {
    p_generation: generationId,
    p_message: message.slice(0, 1000),
    p_attempt_id: attemptId ?? null,
    p_reap: false,
  });
  if (error) throw error;
  for (const row of data ?? []) await trackGenerationOutcome(row, "failed", isDemo, message);
}
