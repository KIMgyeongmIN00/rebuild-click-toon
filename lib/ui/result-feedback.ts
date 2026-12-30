// Result feedback (마음에 들어요 / 아쉬워요) shared by the screens and the routes.
// The rating is the only value a browser sends; whether retrieval fed the result is
// decided and stored by the server (lib/server/result-feedback.ts, bootstrap/0021).
import { z } from "zod";

export const RESULT_RATINGS = ["good", "bad"] as const;
export type ResultRating = (typeof RESULT_RATINGS)[number];

export const RATING_LABELS: Record<ResultRating, string> = { good: "마음에 들어요", bad: "아쉬워요" };

/** The photo analysis answer carries its feedback id here, outside the strict body. */
export const FEEDBACK_ID_HEADER = "x-result-feedback-id";

/** Why a pose result was disappointing. The ids are stored (bootstrap/0033): add, never rename. */
export const BAD_REASONS = ["pose", "character", "hands_face", "style", "other"] as const;
export type BadReason = (typeof BAD_REASONS)[number];
export const REASON_LABELS: Record<BadReason, string> = {
  pose: "자세가 달라요", character: "캐릭터가 달라요", hands_face: "손·얼굴이 어색해요", style: "그림체가 달라요", other: "기타",
};

/** Where a pose result was rated. */
export const FEEDBACK_SURFACES = ["popup", "toolbar", "works"] as const;
export type FeedbackSurface = (typeof FEEDBACK_SURFACES)[number];

/** The workshop asks about one finished picture out of this many. */
export const FEEDBACK_PROMPT_EVERY = 3;

/** A pose result's rating. A reason goes with "bad" only. */
export const generationFeedbackBodySchema = z.object({
  rating: z.enum(RESULT_RATINGS).nullable(),
  reason: z.enum(BAD_REASONS).nullable().optional(),
  surface: z.enum(FEEDBACK_SURFACES).optional(),
}).strict().refine((body) => !body.reason || body.rating === "bad");

/** null cancels the rating. */
export const feedbackBodySchema = z.object({ rating: z.enum(RESULT_RATINGS).nullable() }).strict();

/** Pressing the selected choice again cancels it. */
export const nextRating = (current: ResultRating | null, pressed: ResultRating): ResultRating | null =>
  current === pressed ? null : pressed;
