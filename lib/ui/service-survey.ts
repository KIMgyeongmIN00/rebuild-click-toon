// The satisfaction survey (만족도 조사) shared by the card, the route and the admin page.
// Reason ids are stored (bootstrap/0035): add, never rename.
import { z } from "zod";

export const SURVEY_REASONS = ["quality", "difficult", "speed", "missing_feature", "free_count", "other"] as const;
export type SurveyReason = (typeof SURVEY_REASONS)[number];
export const SURVEY_REASON_LABELS: Record<SurveyReason, string> = {
  quality: "그림 품질", difficult: "사용법이 어려움", speed: "속도", missing_feature: "원하는 기능이 없음", free_count: "무료 횟수", other: "기타",
};
export const SURVEY_SCORES = [1, 2, 3, 4, 5] as const;
/** From this score on there is nothing to complain about: no reasons are asked. */
export const SATISFIED_SCORE = 4;
export const SURVEY_OTHER_MAX = 200;
export const SURVEY_OPINION_MAX = 500;

export type SurveyFrom = "home" | "menu";
/** Opens the survey from anywhere ("의견 보내기" in the profile menu). */
export const OPEN_SURVEY_EVENT = "clicktoon:open-survey";

export const surveyBodySchema = z.object({
  from: z.enum(["home", "menu"]),
  score: z.number().int().min(1).max(5),
  reasons: z.array(z.enum(SURVEY_REASONS)).max(SURVEY_REASONS.length).default([]),
  other: z.string().trim().max(SURVEY_OTHER_MAX).default(""),
  opinion: z.string().trim().max(SURVEY_OPINION_MAX).default(""),
  device: z.enum(["pc", "mobile"]),
}).strict();
export type SurveyBody = z.input<typeof surveyBodySchema>;
