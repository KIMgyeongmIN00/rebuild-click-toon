import { z } from "zod";

// Clearance is a fraction of the figure's standing height, not meters.
export const referencePlacementSchema = z.discriminatedUnion("support", [
  z.object({ support: z.literal("grounded"), clearanceRatio: z.literal(0) }).strict(),
  z.object({ support: z.literal("airborne"), clearanceRatio: z.number().finite().positive().max(1) }).strict(),
  z.object({ support: z.literal("unknown"), clearanceRatio: z.null() }).strict(),
]);

export type ReferencePlacement = z.infer<typeof referencePlacementSchema>;
