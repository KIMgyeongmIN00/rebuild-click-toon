"use client";

import { useEffect, useState, type ReactNode } from "react";
import { browserSupabase } from "@/lib/supabase/browser";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/** One query cache for the whole app, so pages share fetched data. */
export function QueryProvider({ children }: { children: ReactNode }) {
  const [client] = useState(() => new QueryClient({
    defaultOptions: {
      queries: {
        // Data stays fresh for 30 seconds between pages, then refreshes in the background.
        staleTime: 30_000,
        gcTime: 10 * 60_000,
        refetchOnWindowFocus: true,
        retry: 1,
      },
    },
  }));
  // Everything cached belongs to one account: start over when the signed-in
  // user changes (login, logout, another account). Session restores and
  // token refreshes keep the same user and leave the cache alone.
  useEffect(() => {
    let userId: string | null | undefined;
    const { data } = browserSupabase().auth.onAuthStateChange((_event, session) => {
      const next = session?.user?.id ?? null;
      if (userId !== undefined && next !== userId) void client.resetQueries();
      userId = next;
    });
    return () => data.subscription.unsubscribe();
  }, [client]);
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
