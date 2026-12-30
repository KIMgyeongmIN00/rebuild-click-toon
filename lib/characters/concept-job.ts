// What a concept job draws, kept in generations.pose (a concept row has no scene). Rows without it
// are the older single-picture jobs.
import { z } from "zod";

const conceptJobSchema = z.object({
  /** create: from choices alone. views: the side and back of the character's front picture, on one sheet. */
  mode: z.enum(["create", "views"]),
  images: z.array(z.object({ role: z.enum(["style", "outfit", "mood"]), path: z.string().min(1) })).max(9).default([]),
});
export type ConceptJob = z.infer<typeof conceptJobSchema>;

export function conceptJobOf(pose: unknown): ConceptJob | null {
  const value = (pose as { concept?: unknown } | null)?.concept;
  return value === undefined ? null : conceptJobSchema.parse(value);
}

// characters.ref_path is required, but a character made from choices has no picture until its job
// ends. Until then the path ends in this name and no file exists there.
const PENDING = "/pending";
export const pendingRef = (prefix: string) => `${prefix}${PENDING}`;
export const isPendingRef = (path: unknown): boolean => typeof path === "string" && path.endsWith(PENDING);
