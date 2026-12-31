// Server only. The language of one request: the visitor's choice, else the browser's, else Korean.
import type { ReactNode } from "react";
import { cookies, headers } from "next/headers";
import { LocaleProvider } from "./client";
import { LOCALE_COOKIE, localeFromHeader, localeOf, type Locale } from "./locale";
import { translator, type Translate } from "./translate";

export async function getLocale(): Promise<Locale> {
  return localeOf((await cookies()).get(LOCALE_COOKIE)?.value) ?? localeFromHeader((await headers()).get("accept-language"));
}

const loaders = { ko: async () => ({}), en: async () => (await import("./messages/en.json")).default, ja: async () => (await import("./messages/ja.json")).default };

/** For server components. Client components use `useT`. */
export async function getT(): Promise<Translate> {
  const locale = await getLocale();
  return translator(locale, await loaders[locale]());
}

const policies = { ko: async () => ({}), en: async () => (await import("./messages/policy.en.json")).default, ja: async () => (await import("./messages/policy.ja.json")).default };

/** For the policy pages. Their long sentences are in files of their own, which the browser never fetches. */
export async function getPolicyT(): Promise<Translate> {
  const locale = await getLocale();
  return translator(locale, await policies[locale]());
}

/** Around every screen that is translated. The www landing stays Korean. */
export async function Localized({ children }: { children: ReactNode }) {
  return <LocaleProvider locale={await getLocale()}>{children}</LocaleProvider>;
}
