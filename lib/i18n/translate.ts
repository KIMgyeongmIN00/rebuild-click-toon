import { INTL_TAGS, type Locale } from "./locale";

/** Korean text → the same text in one other language. */
export type Messages = Record<string, string>;
type Value = string | number | boolean | null | undefined;
/** `t("{0}장 골랐어요", 3)`. `t.tag` is for `toLocaleString`. */
export type Translate = { (text: string | null | undefined, ...values: Value[]): string; locale: Locale; tag: string };

const NUMBER = /\d[\d,.]*\d|\d/g;

function find(messages: Messages, text: string): string | null {
  if (Object.hasOwn(messages, text)) return messages[text];
  // Text put together elsewhere ("3회 남음", "컬러 · 기본"): numbers stand for {0}, {1}…, and parts are looked up one by one.
  const numbers = text.match(NUMBER);
  if (numbers) {
    let index = 0;
    const shape = text.replace(NUMBER, () => `{${index++}}`);
    if (Object.hasOwn(messages, shape)) return fill(messages[shape], numbers);
  }
  if (text.includes(" · ")) {
    const parts = text.split(" · ").map((part) => find(messages, part));
    if (parts.every((part) => part !== null)) return parts.join(" · ");
  }
  return null;
}

const fill = (text: string, values: readonly Value[]) =>
  text.replace(/\{(\d+)\}/g, (_, index) => { const value = values[Number(index)]; return value === null || value === undefined || value === false || value === true ? "" : String(value); });

/**
 * The Korean sentence is its own key, so a missing translation shows Korean. Text that is not in the
 * list (a member's own title, an already translated sentence) comes back as it is.
 */
export function translator(locale: Locale, messages: Messages): Translate {
  const t = (text: string | null | undefined, ...values: Value[]) => {
    if (!text) return "";
    const found = find(messages, text) ?? text;
    return values.length ? fill(found, values) : found;
  };
  return Object.assign(t, { locale, tag: INTL_TAGS[locale] });
}
