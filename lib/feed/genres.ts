// Genre of a public work: the home's filter and the choice in 내 작품. Ids are stored (bootstrap/0034):
// add, never rename. Labels are the ones character creation offers (lib/characters/creation.ts GENRES).
import { z } from "zod";

export const GENRE_LABELS = {
  daily: "현대 일상", romance: "로맨스", school: "학원", office: "오피스", fantasy: "판타지",
  martial: "무협", action: "액션·느와르", sf: "SF", horror: "공포·스릴러", sports: "스포츠",
} as const;
export type GenreId = keyof typeof GENRE_LABELS;
export const GENRE_IDS = Object.keys(GENRE_LABELS) as [GenreId, ...GenreId[]];
export const genreSchema = z.enum(GENRE_IDS);

/** The genre picked when the character was made; null for a typed one or an imported character. */
export function genreOfCharacter(meta: unknown): GenreId | null {
  const pick = (meta as { creation?: { genre?: { picks?: unknown[] } } } | null)?.creation?.genre?.picks?.[0];
  return GENRE_IDS.find((id) => GENRE_LABELS[id] === pick) ?? null;
}
