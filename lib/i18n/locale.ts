// Which language a visitor sees. Korean is the source language: every other one falls back to it.
export const LOCALES = ["ko", "en", "ja"] as const;
export type Locale = (typeof LOCALES)[number];
export const LOCALE_NAMES: Record<Locale, string> = { ko: "한국어", en: "English", ja: "日本語" };
/** For dates and numbers. */
export const INTL_TAGS: Record<Locale, string> = { ko: "ko-KR", en: "en-US", ja: "ja-JP" };
export const LOCALE_COOKIE = "clicktoon-locale";
export const LOCALE_COOKIE_AGE = 365 * 24 * 60 * 60;

export const localeOf = (value: unknown): Locale | null => (LOCALES as readonly unknown[]).includes(value) ? value as Locale : null;

/** The first language of the browser we have, in its order of preference. English when it asks only for others;
 *  Korean when it names none at all (search engines, link previews). */
export function localeFromHeader(header: string | null | undefined): Locale {
  const wanted = (header ?? "").split(",").map((part, order) => {
    const [tag, ...params] = part.trim().toLowerCase().split(";");
    const quality = Number(params.find((param) => param.trim().startsWith("q="))?.trim().slice(2) ?? 1);
    return { tag, locale: localeOf(tag.split("-")[0]), quality: Number.isFinite(quality) ? quality : 0, order };
  }).filter((item) => item.tag && item.tag !== "*" && item.quality > 0).sort((a, b) => b.quality - a.quality || a.order - b.order);
  return wanted.find((item) => item.locale)?.locale ?? (wanted.length ? "en" : "ko");
}
