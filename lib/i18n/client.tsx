"use client";

import { createContext, use, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { browserSupabase } from "@/lib/supabase/browser";
import { LOCALE_COOKIE, LOCALE_COOKIE_AGE, localeOf, type Locale } from "./locale";
import { translator, type Messages, type Translate } from "./translate";

const KOREAN = translator("ko", {});
const loading = new Map<Locale, Promise<Translate>>([["ko", Promise.resolve(KOREAN)]]);
/** Each language is its own file, fetched only by those who read it. */
function load(locale: Locale): Promise<Translate> {
  let promise = loading.get(locale);
  if (!promise) {
    const file: Promise<{ default: Messages }> = locale === "en" ? import("./messages/en.json") : import("./messages/ja.json");
    promise = file.then((messages) => translator(locale, messages.default));
    // A failed download is tried again next time instead of being remembered.
    promise.catch(() => loading.delete(locale));
    loading.set(locale, promise);
  }
  return promise;
}

// The language in use, for what lives outside the provider: toasts and the cookie notice.
let current = KOREAN;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
/** Only for event handlers in the browser. Screens use `useT`. */
export const currentT = () => current;

type State = { t: Translate; choose: (locale: Locale) => void; switching: boolean };
const Context = createContext<State | null>(null);

/** Kept with the account like the agreements are; the choice works without it. */
async function rememberForAccount(language: Locale) {
  const { auth } = browserSupabase();
  const { data } = await auth.getSession();
  if (data.session) await auth.updateUser({ data: { language } });
}

/** `locale` is what the server chose for this request (lib/i18n/server.ts). */
export function LocaleProvider({ locale: first, children }: { locale: Locale; children: ReactNode }) {
  const router = useRouter();
  const [locale, setLocale] = useState(first);
  const [switching, startTransition] = useTransition();
  const t = locale === "ko" ? KOREAN : use(load(locale));
  useEffect(() => {
    current = t;
    document.documentElement.lang = t.locale;
    listeners.forEach((listener) => listener());
  }, [t]);
  const show = useCallback((next: Locale) => {
    document.cookie = `${LOCALE_COOKIE}=${next}; path=/; max-age=${LOCALE_COOKIE_AGE}; samesite=lax${location.protocol === "https:" ? "; secure" : ""}`;
    // A transition keeps the screen, with everything typed on it, until the new language is here.
    startTransition(async () => {
      await load(next);
      startTransition(() => setLocale(next));
      // What the server wrote (page headings of server components) follows; the screen does not wait for it.
      router.refresh();
    });
  }, [router]);
  const choose = useCallback((next: Locale) => { show(next); void rememberForAccount(next); }, [show]);
  // A browser without a choice of its own takes the account's (a new device, after signing in).
  useEffect(() => {
    if (document.cookie.includes(`${LOCALE_COOKIE}=`)) return;
    let left = false;
    void browserSupabase().auth.getSession().then(({ data }) => {
      const saved = localeOf(data.session?.user.user_metadata?.language);
      if (saved && !left) show(saved);
    });
    return () => { left = true; };
  }, [show]);
  const state = useMemo<State>(() => ({ t, switching, choose }), [t, switching, choose]);
  return <Context value={state}>{children}</Context>;
}

/** Text in the visitor's language: `const t = useT(); t("저장")`. */
export function useT(): Translate {
  const inside = useContext(Context);
  const outside = useSyncExternalStore(subscribe, currentT, () => KOREAN);
  return inside?.t ?? outside;
}

export function useLocaleChoice() {
  const state = useContext(Context);
  return { locale: state?.t.locale ?? "ko", choose: state?.choose ?? null, switching: state?.switching ?? false };
}
