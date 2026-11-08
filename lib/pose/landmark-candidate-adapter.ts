import { z } from "zod";

// This boundary validates supplied values only. It does not infer landmarks,
// calculate rotations, access images, or apply a pose to a scene.
const id = z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/).refine(
  (value) => !["__proto__", "prototype", "constructor"].includes(value),
  "Reserved identifier",
);
// Rig versions are values, not object keys. They can be namespaced (e.g.
// ultimate-bony/v1); joint and landmark IDs keep the stricter key schema.
const rigVersion = z.string().max(80).regex(/^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)?$/);
const unit = z.number().finite().min(0).max(1);
const rotation = z.tuple([z.number().finite(), z.number().finite(), z.number().finite()]);

const landmarkSchema = z.object({
  id,
  // Image-normalized x/y; z follows the producer's declared image convention.
  x: unit,
  y: unit,
  z: z.number().finite(),
  visibility: unit.optional(),
}).strict();

const candidateSchema = z.object({
  jointId: id,
  rotation,
  requiredLandmarks: z.array(id).min(1),
  // If a parent or auxiliary joint is rejected, this joint must not be applied.
  dependsOn: z.array(id).default([]),
}).strict();

const inputSchema = z.object({
  coordinateSystem: z.literal("normalized-image"),
  rigVersion,
  candidateRigVersion: rigVersion,
  currentBones: z.record(id, rotation),
  landmarks: z.array(landmarkSchema),
  candidates: z.array(candidateSchema),
  // Threshold is mandatory: a product-calibrated threshold does not yet exist.
  minimumVisibility: unit,
}).strict();

export type LandmarkCandidateInput = z.input<typeof inputSchema>;
export type RejectionReason = "missing-landmark" | "missing-visibility" | "low-visibility" | "unsafe-dependency";
export type LandmarkCandidateResult = {
  bones: Record<string, [number, number, number]>;
  accepted: string[];
  rejected: { jointId: string; reason: RejectionReason }[];
};

/** Creates a pose candidate; caller must separately verify figure identity/revision before applying. */
export function protectLandmarkCandidates(input: LandmarkCandidateInput): LandmarkCandidateResult {
  const data = inputSchema.parse(input);
  if (data.rigVersion !== data.candidateRigVersion) throw new Error("Rig version mismatch");

  const landmarks = new Map(data.landmarks.map((landmark) => [landmark.id, landmark]));
  if (landmarks.size !== data.landmarks.length) throw new Error("Duplicate landmark ID");
  const candidates = new Map(data.candidates.map((candidate) => [candidate.jointId, candidate]));
  if (candidates.size !== data.candidates.length) throw new Error("Duplicate joint ID");

  const decisions = new Map<string, RejectionReason | null>();
  const visiting = new Set<string>();
  const evaluate = (jointId: string): RejectionReason | null => {
    if (decisions.has(jointId)) return decisions.get(jointId)!;
    const candidate = candidates.get(jointId);
    if (!candidate) return "unsafe-dependency";
    // A cycle cannot establish a safe parent and must fail closed.
    if (visiting.has(jointId)) return "unsafe-dependency";
    visiting.add(jointId);
    let reason: RejectionReason | null = null;
    for (const landmarkId of candidate.requiredLandmarks) {
      const point = landmarks.get(landmarkId);
      if (!point) { reason = "missing-landmark"; break; }
      if (point.visibility === undefined) { reason = "missing-visibility"; break; }
      if (point.visibility < data.minimumVisibility) { reason = "low-visibility"; break; }
    }
    if (!reason && candidate.dependsOn.some((dependency) => evaluate(dependency) !== null)) {
      reason = "unsafe-dependency";
    }
    visiting.delete(jointId);
    decisions.set(jointId, reason);
    return reason;
  };

  const bones = { ...data.currentBones };
  const accepted: string[] = [];
  const rejected: LandmarkCandidateResult["rejected"] = [];
  for (const candidate of data.candidates) {
    const reason = evaluate(candidate.jointId);
    if (reason) rejected.push({ jointId: candidate.jointId, reason });
    else {
      bones[candidate.jointId] = [...candidate.rotation];
      accepted.push(candidate.jointId);
    }
  }
  return { bones, accepted, rejected };
}
