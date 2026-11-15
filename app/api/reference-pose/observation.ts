import { z } from "zod";

// A missing observation is deliberately not treated as visible.
export function observationSchema<T extends string>(jointIds: [T, ...T[]]) {
  return z.object({
    view: z.string().min(1).max(500),
    subjectLaterality: z.string().min(1).max(500),
    joints: z.array(z.object({
      id: z.enum(jointIds),
      visibility: z.enum(["visible", "occluded", "cropped", "uncertain"]),
      screenDirection: z.string().min(1).max(300),
      bending: z.string().min(1).max(300),
    }).strict()).max(jointIds.length),
  }).strict().superRefine((value, ctx) => {
    if (new Set(value.joints.map((joint) => joint.id)).size !== value.joints.length) {
      ctx.addIssue({ code: "custom", message: "Duplicate joint observation" });
    }
  });
}

export function observedVisibleIds<T extends string>(observation: { joints: { id: T; visibility: string }[] }): Set<T> {
  return new Set(observation.joints.filter((joint) => joint.visibility === "visible").map((joint) => joint.id));
}
