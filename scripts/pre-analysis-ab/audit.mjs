// Paid experiment calls join the same Supabase ledger as application calls.
export async function experimentAudit(jiti) {
  const { serverSupabase } = await jiti.import("@/lib/supabase/server");
  const db = serverSupabase();
  const ready = await db.from("ai_call_events").select("id").limit(1);
  if (ready.error) throw new Error("AI call ledger unavailable. Apply migration 0017 before this paid experiment.");
  return async (row) => {
    const { error } = await db.from("ai_call_events").insert({
      ...row,
      input_meta: { ...row.input_meta, source_kind: "experiment" },
    });
    if (error) throw error;
  };
}
