/**
 * "이런 포즈는 어때요?": what the home feed offers when a search finds nothing.
 * Plain string rules over compositions the browser already has (no AI, no embeddings).
 * Client-safe and pure.
 * [현재 미사용 · 추후 사용] 홈 검색을 2026-12-26에 화면에서 빼서 지금은 표시되지 않는다.
 */
export const SUGGESTION_LIMIT = 8;

export type SuggestionCandidate = {
  /** The composition (preset:…, duo:…, result:…, saved:…): one card per key. */
  key: string;
  /** Title, labels, tags and preset hints to compare with the search. */
  texts: string[];
  figureCount: number;
  /** 7-day uses x 3 + likes, as in the feed's 인기 order. */
  popularity: number;
  /** The card would load a full-size picture (public results have no public thumbnail). */
  fullSize: boolean;
};

/** Wordings that share no substring with the preset they mean. */
const CUES: [RegExp, string[]][] = [
  [/앉/, ["앉기"]],
  [/뛰|질주/, ["달리기", "질주"]],
  [/싸우|싸움|전투|격투/, ["액션"]],
];
const DUO_CUE = /두\s*사람|둘이|2인|같이|함께|커플|서로|마주/;

/** The words the feed search uses: single characters match too much to count. */
export const searchWords = (query: string) => query.trim().toLowerCase().split(/\s+/).filter((word) => word.length > 1);

/** Only for a search that really found nothing: not while pages are still coming, not after a failure. */
export function shouldSuggest(state: { query: string; results: number; loading: boolean; error: boolean }): boolean {
  return searchWords(state.query).length > 0 && state.results === 0 && !state.loading && !state.error;
}

const bigrams = (word: string) => Array.from({ length: word.length - 1 }, (_, index) => word.slice(index, index + 2));

/** 0 = unrelated. A whole word counts most, then a cue, a two-person wording, and a two-letter piece of a word. */
export function relatedness(query: string, candidate: Pick<SuggestionCandidate, "texts" | "figureCount">): number {
  const text = candidate.texts.join("\n").toLowerCase();
  const has = (part: string) => text.includes(part);
  let score = 0;
  for (const word of searchWords(query)) {
    if (has(word)) score += 4;
    else if (word.length > 2 && bigrams(word).some(has)) score += 1;
  }
  for (const [pattern, words] of CUES) if (pattern.test(query) && words.some(has)) score += 3;
  if (candidate.figureCount >= 2 && DUO_CUE.test(query)) score += 2;
  return score;
}

/**
 * Related compositions first (closest, then most popular, then light pictures); empty places
 * go to popular and default ones. Unrelated full-size pictures are never loaded just to fill.
 * Ties keep the given order, so the caller lists its default picks first.
 */
export function pickSuggestions<T extends SuggestionCandidate>(query: string, candidates: readonly T[], limit = SUGGESTION_LIMIT): T[] {
  const ranked = candidates
    .map((candidate) => ({ candidate, score: relatedness(query, candidate) }))
    .filter(({ candidate, score }) => score > 0 || !candidate.fullSize)
    .sort((a, b) => b.score - a.score || b.candidate.popularity - a.candidate.popularity || Number(a.candidate.fullSize) - Number(b.candidate.fullSize));
  const seen = new Set<string>();
  const picked: T[] = [];
  for (const { candidate } of ranked) {
    if (picked.length >= limit) break;
    if (seen.has(candidate.key)) continue;
    seen.add(candidate.key);
    picked.push(candidate);
  }
  return picked;
}
