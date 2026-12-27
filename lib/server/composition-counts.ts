// Server only. 7-day "이 구도로 만들기" counts, for /api/compositions/counts and the home's first HTML.
import { serverSupabase } from "@/lib/supabase/server";
import { logFailure } from "@/lib/server/log";

/** One count per key, 0 when it was not used. A failed lookup answers zeros. */
export async function compositionCounts(keys: readonly string[]): Promise<Record<string, number>> {
  const counts: Record<string, number> = Object.fromEntries(keys.map((key) => [key, 0]));
  if (!keys.length) return counts;
  const since = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const { data, error } = await serverSupabase().from("composition_uses").select("composition_key").in("composition_key", [...keys]).gt("created_at", since).limit(20_000);
  if (error) logFailure("compositions/counts", error);
  for (const row of data ?? []) counts[row.composition_key] = (counts[row.composition_key] ?? 0) + 1;
  return counts;
}
