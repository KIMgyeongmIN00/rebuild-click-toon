/**
 * The one look for "selected" (DESIGN.md 3장): accent border or ring, a 10% accent fill, and bold
 * accent text. 10% is the limit: accent text on a 15% fill drops to 4.2:1.
 * Add the element's own `border`, radius and padding next to these.
 */

/** Cards with a picture or several lines. The card's own label turns bold and accent. */
export const choiceCard = (on: boolean) => on
  ? "border-[var(--accent)] bg-[var(--accent)]/10 ring-1 ring-[var(--accent)]"
  : "border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-2)]";

/** Short text options: radio cells, presets, filters shown as squares. */
export const choice = (on: boolean) => on
  ? `${choiceCard(true)} font-semibold text-[var(--accent)]`
  : choiceCard(false);

/** Capsule filters. A ring instead of a border, so nothing moves when it is picked. */
export const chip = (on: boolean) => on
  ? "bg-[var(--accent)]/10 font-semibold text-[var(--accent)] ring-1 ring-[var(--accent)]"
  : "bg-[var(--surface)] text-[var(--muted)] ring-1 ring-[var(--border)] hover:text-[var(--foreground)]";

/** One tab of a bar. The bar is `surface-2` with `p-1`; the picked tab is the raised one. */
export const tab = (on: boolean) => on
  ? "bg-[var(--surface)] text-[var(--accent)] shadow-sm"
  : "text-[var(--muted)] hover:text-[var(--foreground)]";

/** Side menu and list rows. */
export const row = (on: boolean) => on
  ? "bg-[var(--accent)]/10 font-semibold text-[var(--accent)]"
  : "text-[var(--muted)] hover:bg-[var(--surface-2)]/60 hover:text-[var(--foreground)]";
