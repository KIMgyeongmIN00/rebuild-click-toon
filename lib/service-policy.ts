/** Rules shown to visitors. The database (`service_policy`, 0031, and `plans`) decides; this is only for display. */
export type ServicePolicy = {
  /** Most free generations a member can hold. */
  freeGenerations: number;
  /** Hours until a used free generation comes back. */
  freeReturnHours: number;
};

/** Shown until the live values arrive, or when they cannot be read. */
export const DEFAULT_POLICY: ServicePolicy = { freeGenerations: 3, freeReturnHours: 24 };
