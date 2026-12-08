// Result feedback (마음에 들어요 / 아쉬워요) shared by the screens and the routes.
// The rating is the only value a browser sends; whether retrieval fed the result is
// decided and stored by the server (lib/server/result-feedback.ts, bootstrap/0021).
import { z } from "zod";

export const RESULT_RATINGS = ["good", "bad"] as const;
export type ResultRating = (typeof RESULT_RATINGS)[number];

export const RATING_LABELS: Record<ResultRating, string> = { good: "마음에 들어요", bad: "아쉬워요" };

/** The photo analysis answer carries its feedback id here, outside the strict body. */
export const FEEDBACK_ID_HEADER = "x-result-feedback-id";

/** null cancels the rating. */
export const feedbackBodySchema = z.object({ rating: z.enum(RESULT_RATINGS).nullable() }).strict();

/** Pressing the selected choice again cancels it. */
export const nextRating = (current: ResultRating | null, pressed: ResultRating): ResultRating | null =>
  current === pressed ? null : pressed;
