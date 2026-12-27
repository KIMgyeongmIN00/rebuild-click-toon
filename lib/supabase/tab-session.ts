"use client";

import { useEffect, useRef } from "react";
import { browserSupabase } from "@/lib/supabase/browser";

// Supabase already tells every open tab about a sign-in or sign-out (BroadcastChannel), but the
// event looks the same in the tab that caused it. These helpers tell the two apart.

let signingOut = false;

/** True while this tab is the one signing out; other tabs only hear about it. */
export const isSigningOutHere = () => signingOut;

/** Sign out from this tab. The caller decides where to go next. */
export async function signOutHere() {
  signingOut = true;
  try {
    return await browserSupabase().auth.signOut();
  } finally {
    signingOut = false;
  }
}

/**
 * Login and sign-up pages: leave for `next` when the account signs in from another tab.
 * `busy` means this tab is signing in itself and moves on its own.
 */
export function useFollowSignIn(next: string, busy: boolean) {
  const latest = useRef({ next, busy });
  useEffect(() => { latest.current = { next, busy }; }, [next, busy]);
  useEffect(() => {
    const { data } = browserSupabase().auth.onAuthStateChange((event, session) => {
      if (event !== "SIGNED_IN" || !session || latest.current.busy) return;
      // Supabase must not be called inside its own callback.
      setTimeout(() => {
        // Ask the server first: a stored session of a deleted or suspended account also reports
        // SIGNED_IN, and the proxy would send it straight back here, over and over.
        void browserSupabase().auth.getUser().then(({ data: { user } }) => {
          // A full load, so the proxy sees the new cookie and can still ask for the agreements.
          if (user && !latest.current.busy) window.location.replace(latest.current.next);
        });
      }, 0);
    });
    return () => data.subscription.unsubscribe();
  }, []);
}
