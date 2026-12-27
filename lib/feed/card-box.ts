/** Fixed card geometry for the feed grid: every size is known before a picture loads. */

const ASPECT_RATIOS = { "1:1": 1, "3:4": 3 / 4, "4:3": 4 / 3, "9:16": 9 / 16, "16:9": 16 / 9 } as const;

/** Old rows (and unknown values) have no stored aspect: they are drawn as 3:4. */
export const DEFAULT_ASPECT = ASPECT_RATIOS["3:4"];

/** Saved-pose cards use a fixed 4:3 box. */
export const POSE_CARD_RATIO = ASPECT_RATIOS["4:3"];

/** Height of the caption block (title, author line, tag row) in px. Skeleton and card use the same value. */
export const CARD_CAPTION_HEIGHT = 96;

/** Width the picture's width/height attributes are computed at; CSS scales the box, the ratio stays. */
export const PICTURE_BOX_WIDTH = 480;

/** Gap between cards in px (grid gap and column gap). */
export const CARD_GAP = 12;

/** width / height of a stored pose aspect such as "9:16"; the 3:4 default for null or anything unknown. */
export function aspectToRatio(aspect: string | null | undefined): number {
  return aspect && Object.hasOwn(ASPECT_RATIOS, aspect) ? ASPECT_RATIOS[aspect as keyof typeof ASPECT_RATIOS] : DEFAULT_ASPECT;
}

/** A usable ratio, or the 3:4 default for 0, NaN, negatives and non-numbers. */
export function safeRatio(ratio: unknown): number {
  return typeof ratio === "number" && Number.isFinite(ratio) && ratio > 0 ? ratio : DEFAULT_ASPECT;
}

/** The picture box for a card of `width` px: whole pixels, the same on the server and in the browser. */
export function cardBox(ratio: unknown, width: number): { width: number; height: number } {
  return { width: Math.round(width), height: Math.round(width / safeRatio(ratio)) };
}

/** Card height in px at a column width: picture box plus the fixed caption. */
export const cardHeight = (ratio: unknown, width: number) => cardBox(ratio, width).height + CARD_CAPTION_HEIGHT;

/**
 * Greedy masonry: each card goes to the currently shortest column (ties: leftmost).
 * It depends only on the cards before it, so appending a page never moves a card that
 * is already placed, and it does not look at whether any picture has loaded.
 * `ratios` are the cards' width/height; returns card indexes per column in order.
 */
export function placeInColumns(ratios: readonly number[], columns: number, columnWidth = 240): number[][] {
  const count = Math.max(1, Math.floor(columns) || 1);
  const placed: number[][] = Array.from({ length: count }, () => []);
  const heights = new Array<number>(count).fill(0);
  ratios.forEach((ratio, index) => {
    let target = 0;
    for (let column = 1; column < count; column += 1) if (heights[column] < heights[target]) target = column;
    placed[target].push(index);
    heights[target] += cardHeight(ratio, columnWidth) + CARD_GAP;
  });
  return placed;
}

/** Column counts by breakpoint: default, md, lg. */
export const FEED_COLUMNS = [2, 3, 4] as const;

/**
 * Where each card goes, as CSS that needs no script: the server's HTML already has the final layout
 * at every width. A card's top is `a` column widths plus `b` px, because every card above it is
 * a picture box (column width / ratio, inside a 1px border), the fixed caption and the gap.
 * Each breakpoint's values sit in custom properties (--l2, --t3, ...) that `FeedColumns` picks from.
 * `100cqw` is the feed's own width, so the parent must be a size container.
 */
export function feedLayout(ratios: readonly number[]): { list: Record<string, string>; cards: Record<string, string>[] } {
  const list: Record<string, string> = {};
  const cards = ratios.map((): Record<string, string> => ({}));
  const css = (a: number, b: number, width: string) => `calc(${width} * ${+a.toFixed(5)} + ${+b.toFixed(3)}px)`;
  for (const count of FEED_COLUMNS) {
    const width = `(100cqw - ${(count - 1) * CARD_GAP}px) / ${count}`;
    list[`--w${count}`] = `calc(${width})`;
    const bottoms = placeInColumns(ratios, count).map((indexes, column) => {
      let a = 0, b = 0;
      for (const index of indexes) {
        cards[index][`--l${count}`] = css(column, column * CARD_GAP, width);
        cards[index][`--t${count}`] = css(a, b, width);
        const box = cardBox(ratios[index], PICTURE_BOX_WIDTH);
        const tall = box.height / box.width;
        a += tall;
        b += 2 - 2 * tall + CARD_CAPTION_HEIGHT + CARD_GAP;
      }
      return css(a, Math.max(0, b - CARD_GAP), width);
    });
    list[`--h${count}`] = `max(${bottoms.join(", ")})`;
  }
  return { list, cards };
}
