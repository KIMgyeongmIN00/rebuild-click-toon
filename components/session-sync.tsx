"use client";

import { useEffect } from "react";
import { browserSupabase } from "@/lib/supabase/browser";
import { isPublicPath } from "@/lib/supabase/public-paths";
import { isSigningOutHere } from "@/lib/supabase/tab-session";

/**
 * Signed out in another tab (or the session ended): a page that needs an account goes to the login
 * page and comes back after signing in. Public pages stay, so unsaved work in the workshop is kept.
 */
export function SessionSync() {
  useEffect(() => {
    const { data } = browserSupabase().auth.onAuthStateChange((event) => {
      if (event !== "SIGNED_OUT" || isSigningOutHere()) return;
      // Supabase must not be called inside its own callback.
      setTimeout(() => {
        const { pathname, search } = window.location;
        const consent = pathname === "/auth/consent";
        if (isPublicPath(pathname) && !consent) return;
        void browserSupabase().auth.getSession().then(({ data: { session } }) => {
          // Signed in again meanwhile: nothing to leave.
          if (session) return;
          window.location.replace(consent ? "/login" : `/login?next=${encodeURIComponent(pathname + search)}`);
        });
      }, 0);
    });
    return () => data.subscription.unsubscribe();
  }, []);
  return null;
}
