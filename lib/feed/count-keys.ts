/**
 * Which compositions the home asks `/api/compositions/counts` for.
 * A shared card already carries its 7-day `uses` from `/api/feed`, and the card shows that
 * number first, so its key is left out: the request then stays the same as the feed grows,
 * instead of a new, longer one per page. An older answer without `uses` still gets its key.
 */
type SharedItem = { kind: "pose" | "result"; id: string; uses?: number | null };

/** The key `composition_uses` records for a shared result or public saved pose. */
export const sharedUseKey = (item: Pick<SharedItem, "kind" | "id">): string => `${item.kind === "result" ? "result" : "saved"}:${item.id}`;

export function countKeys(exampleKeys: readonly string[], shared: readonly SharedItem[]): string[] {
  const missing = shared.filter((item) => typeof item.uses !== "number" || !Number.isFinite(item.uses)).map(sharedUseKey);
  return [...new Set([...exampleKeys, ...missing])];
}
