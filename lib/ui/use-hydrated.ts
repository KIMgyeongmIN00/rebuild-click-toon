"use client";

import { useSyncExternalStore } from "react";

const noop = () => () => {};
/**
 * False during the server render and hydration, true afterwards. Text that
 * depends on browser-only data (the query cache, storage) waits for it so
 * the first client render matches the server HTML.
 */
export function useHydrated(): boolean {
  return useSyncExternalStore(noop, () => true, () => false);
}
