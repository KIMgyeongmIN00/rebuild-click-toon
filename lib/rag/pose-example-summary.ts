// Shared by the photo query (server) and the pose example index (server, seed script).
// One deterministic vocabulary for both sides of photo-pose example retrieval:
//  - index: joint values → semantic pose (limb directions, angle degrees) → traits → text;
//  - query: the observation's structured `poseKey` (same words) → traits → text.
// No model call builds either text, so both stay comparable without an extra LLM pass.
// Left and right are always the subject's own sides: the figure frame's +X is the subject's left
// (lib/pose/ultimate-rig-data-map.ts FIGURE FRAME), and the observer is asked for the same.
import { createHash } from "node:crypto";
import { ULTIMATE_RIG_VERSION, type UltimateRigPose } from "@/lib/pose/ultimate-rig";
import { ANGLE_CONTROL_IDS, LIMB_IDS, RIG_DATA_MAP_SCHEMA, type LimbId, type Vec3 } from "@/lib/pose/ultimate-rig-data-map";
import { describeUltimatePose, type SemanticPose } from "@/lib/pose/ultimate-rig-semantic-pose";

/** Bump when a word, threshold or the text template changes; vectors of different versions never mix. */
export const POSE_SUMMARY_VERSION = 1;
export const POSE_EXAMPLE_RIG_VERSION = ULTIMATE_RIG_VERSION;
/** Limb directions in the figure frame, angle controls in semantic degrees (the estimate's own format). */
export const POSE_EXAMPLE_CONTRACT = RIG_DATA_MAP_SCHEMA;

export const STANCES = [
  "upright legs", "upright, knees bent", "stride", "one thigh raised", "legs wide apart",
  "thighs forward, knees bent", "thighs forward, knees folded", "thighs forward, legs straight",
  "kneeling", "kneeling on one knee", "legs crossed", "other",
] as const;
export const UPPER_ARMS = [
  "down", "low forward", "low to the side", "low back", "forward", "to the side", "back", "across the body",
  "raised forward", "raised to the side", "overhead",
] as const;
export const THIGHS = ["down", "angled forward", "angled back", "angled to the side", "forward", "to the side", "raised"] as const;
export const BENDS = ["straight", "bent", "folded"] as const;
export const TORSOS = ["upright", "leaning forward", "bowing", "leaning back"] as const;
export const HEADS = ["level", "looking down", "looking up"] as const;
export const TURNS = ["none", "toward its left", "toward its right"] as const;

export type Stance = (typeof STANCES)[number];
export type UpperArm = (typeof UPPER_ARMS)[number];
export type Thigh = (typeof THIGHS)[number];
export type Bend = (typeof BENDS)[number];
export type Torso = (typeof TORSOS)[number];
export type Head = (typeof HEADS)[number];
export type Turn = (typeof TURNS)[number];

/** null = unknown (only a query has unknown parts; an indexed pose knows every part). */
export type PoseTraits = {
  stance: Stance | null;
  torso: Torso | null;
  torsoTurn: Turn | null;
  head: Head | null;
  headTurn: Turn | null;
  leftArm: { upper: UpperArm | null; elbow: Bend | null };
  rightArm: { upper: UpperArm | null; elbow: Bend | null };
  leftLeg: { thigh: Thigh | null; knee: Bend | null };
  rightLeg: { thigh: Thigh | null; knee: Bend | null };
};

const DEG = 180 / Math.PI;
const unit = (v: Vec3 | undefined): Vec3 | null => {
  if (!v || !v.every(Number.isFinite)) return null;
  const length = Math.hypot(...v);
  return length < 1e-6 ? null : [v[0] / length, v[1] / length, v[2] / length];
};
const elevation = (v: Vec3) => Math.asin(Math.max(-1, Math.min(1, v[1]))) * DEG;
const angleBetween = (a: Vec3, b: Vec3) => Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))) * DEG;

/** Elbow or knee: degrees the lower bone deviates from the upper bone's line. */
export function bendOf(upper: Vec3, lower: Vec3): Bend {
  const degrees = angleBetween(upper, lower);
  return degrees < 30 ? "straight" : degrees < 105 ? "bent" : "folded";
}

/** `side` +1 for the subject's left, -1 for the right: "out" is away from the body midline. */
export function upperArmOf(direction: Vec3, side: 1 | -1): UpperArm {
  const elev = elevation(direction);
  const out = direction[0] * side, forward = direction[2];
  if (elev >= 55) return "overhead";
  if (elev >= 20) return forward >= Math.abs(out) ? "raised forward" : "raised to the side";
  const sagittal = Math.abs(forward) >= Math.abs(out);
  if (elev >= -30) return sagittal ? (forward > 0 ? "forward" : "back") : out > 0 ? "to the side" : "across the body";
  if (elev >= -65) return sagittal ? (forward > 0 ? "low forward" : "low back") : out > 0 ? "low to the side" : "across the body";
  return "down";
}

export function thighOf(direction: Vec3, side: 1 | -1): Thigh {
  const elev = elevation(direction);
  const out = direction[0] * side, forward = direction[2];
  if (elev > 25) return "raised";
  const sagittal = Math.abs(forward) >= Math.abs(out);
  if (elev > -25) return sagittal ? (forward > 0 ? "forward" : "angled back") : "to the side";
  if (elev > -65) return sagittal ? (forward > 0 ? "angled forward" : "angled back") : "angled to the side";
  return "down";
}

/** Forward swing of a thigh in the side view, degrees: 0 straight down, + forward. */
const swing = (thigh: Vec3) => Math.atan2(thigh[2], -thigh[1]) * DEG;

type Leg = { thigh: Vec3; shin: Vec3; side: 1 | -1 };
/** A shin lying back along the ground behind its knee (seiza included). */
const kneeling = ({ thigh, shin }: Leg) => angleBetween(thigh, shin) >= 85 && shin[2] < -0.55 && shin[1] > -0.6;
const crossing = ({ thigh, shin, side }: Leg) => thigh[0] * side > 0.3 && shin[0] * side < -0.3 && angleBetween(thigh, shin) >= 90;
const forwardThigh = ({ thigh }: Leg) => elevation(thigh) > -45 && thigh[2] > 0.5;

export function stanceOf(left: Leg, right: Leg): Stance {
  const legs = [left, right];
  const bends = legs.map((leg) => angleBetween(leg.thigh, leg.shin));
  const kneels = legs.filter(kneeling).length;
  if (kneels === 2) return "kneeling";
  if (kneels === 1) return "kneeling on one knee";
  if (legs.every(crossing)) return "legs crossed";
  if (legs.every(forwardThigh)) {
    if (bends.every((bend) => bend < 30)) return "thighs forward, legs straight";
    return (bends[0] + bends[1]) / 2 >= 105 ? "thighs forward, knees folded" : "thighs forward, knees bent";
  }
  const swings = legs.map((leg) => swing(leg.thigh));
  const raised = legs.findIndex((leg) => elevation(leg.thigh) > -25);
  if (raised >= 0 && swings[1 - raised] > -15 && elevation(legs[1 - raised].thigh) < -55) return "one thigh raised";
  if (Math.abs(swings[0] - swings[1]) >= 30 && Math.min(...swings) < -15) return "stride";
  if (legs.every((leg) => leg.thigh[0] * leg.side > 0.35)) return "legs wide apart";
  if (legs.every((leg) => elevation(leg.thigh) < -55)) return bends.some((bend) => bend >= 30) ? "upright, knees bent" : "upright legs";
  return "other";
}

const turnOf = (degrees: number, threshold: number): Turn =>
  Math.abs(degrees) < threshold ? "none" : degrees > 0 ? "toward its left" : "toward its right";

/**
 * Traits of a complete semantic pose in the figure frame. Returns null when a limb is missing or
 * not finite: such a pose is not indexed.
 */
export function poseTraits(pose: Required<SemanticPose>): PoseTraits | null {
  const limb = (id: LimbId) => unit(pose.limbs[id]);
  const parts = Object.fromEntries(LIMB_IDS.map((id) => [id, limb(id)])) as Record<LimbId, Vec3 | null>;
  if (LIMB_IDS.some((id) => !parts[id])) return null;
  const p = parts as Record<LimbId, Vec3>;
  const angle = (id: string, axis: number) => {
    const value = pose.angles[id]?.[axis] ?? 0;
    return Number.isFinite(value) ? value : NaN;
  };
  // The whole-body pitch is the pelvis plus the spine; turn and lean read the spine alone.
  const pitch = angle("root", 0) + angle("torso", 0);
  const values = [pitch, angle("torso", 1), angle("head", 0), angle("head", 1)];
  if (!values.every(Number.isFinite)) return null;
  const nod = angle("head", 0);
  return {
    stance: stanceOf({ thigh: p.hip_l, shin: p.knee_l, side: 1 }, { thigh: p.hip_r, shin: p.knee_r, side: -1 }),
    torso: pitch >= 40 ? "bowing" : pitch >= 12 ? "leaning forward" : pitch <= -10 ? "leaning back" : "upright",
    torsoTurn: turnOf(angle("torso", 1), 15),
    head: nod >= 15 ? "looking down" : nod <= -10 ? "looking up" : "level",
    headTurn: turnOf(angle("head", 1), 20),
    leftArm: { upper: upperArmOf(p.shoulder_l, 1), elbow: bendOf(p.shoulder_l, p.elbow_l) },
    rightArm: { upper: upperArmOf(p.shoulder_r, -1), elbow: bendOf(p.shoulder_r, p.elbow_r) },
    leftLeg: { thigh: thighOf(p.hip_l, 1), knee: bendOf(p.hip_l, p.knee_l) },
    rightLeg: { thigh: thighOf(p.hip_r, -1), knee: bendOf(p.hip_r, p.knee_r) },
  };
}

/** The embedded text. Unknown parts are left out; the template is the same for both sides. */
export function poseSummary(traits: PoseTraits): string {
  const parts: string[] = [];
  const add = (label: string, value: string | null) => { if (value) parts.push(`${label}: ${value}`); };
  add("stance", traits.stance);
  add("torso", traits.torso);
  add("torso twist", traits.torsoTurn);
  add("head", traits.head);
  add("head turn", traits.headTurn);
  for (const [label, arm] of [["left arm", traits.leftArm], ["right arm", traits.rightArm]] as const) {
    add(`${label} upper`, arm.upper);
    add(`${label} elbow`, arm.elbow);
  }
  for (const [label, leg] of [["left leg", traits.leftLeg], ["right leg", traits.rightLeg]] as const) {
    add(`${label} thigh`, leg.thigh);
    add(`${label} knee`, leg.knee);
  }
  return `figure pose v${POSE_SUMMARY_VERSION}. ${parts.join("; ")}.`;
}

type TraitValue = string | null;
const traitList = (t: PoseTraits): TraitValue[] => [
  t.stance, t.torso, t.torsoTurn, t.head, t.headTurn,
  t.leftArm.upper, t.leftArm.elbow, t.rightArm.upper, t.rightArm.elbow,
  t.leftLeg.thigh, t.leftLeg.knee, t.rightLeg.thigh, t.rightLeg.knee,
];

/** Share of the query's known traits the candidate has exactly, and how many the query knows. */
export function traitAgreement(query: PoseTraits, candidate: PoseTraits): { agreement: number; known: number } {
  const q = traitList(query), c = traitList(candidate);
  let known = 0, same = 0;
  q.forEach((value, i) => {
    if (value === null) return;
    known++;
    if (value === c[i]) same++;
  });
  return { agreement: known ? same / known : 0, known };
}

const round = (value: number, step: number) => (Math.round(value / step) * step || 0).toFixed(step < 1 ? 1 : 0);

/**
 * Near-duplicate key: directions on a 0.2 grid, degrees on a 10-degree grid. Two poses with the
 * same key are treated as the same example (dedupe within an owner and against the seeds).
 */
export function poseSignature(pose: Required<SemanticPose>): string {
  const limbs = LIMB_IDS.map((id) => `${id}=${(pose.limbs[id] ?? [0, 0, 0]).map((v) => round(v, 0.2)).join(",")}`);
  const angles = ANGLE_CONTROL_IDS.flatMap((id) => {
    const value = pose.angles[id];
    if (!value) return [];
    const rounded = value.map((v) => round(v, 10));
    return rounded.every((v) => v === "0") ? [] : [`${id}=${rounded.join(",")}`];
  });
  return createHash("sha256").update(`v${POSE_SUMMARY_VERSION}|${limbs.join("|")}|${angles.join("|")}`).digest("hex");
}

/**
 * The semantic pose of one stored figure, in the estimate's format. The pelvis yaw is removed first:
 * which way a figure faces is a camera and figure matter (the photo route also drops it), so a
 * figure turned around in the workshop describes the same pose.
 */
export function semanticPoseOfRig(pose: UltimateRigPose): Required<SemanticPose> {
  const root = pose.joints.root;
  const joints = root ? { ...pose.joints, root: [root[0], 0, root[2]] as Vec3 } : pose.joints;
  return describeUltimatePose({ ...pose, joints });
}

/** True for a pose with every editable rotation at (about) zero: the untouched T-pose rest. */
export function isRestPose(pose: UltimateRigPose): boolean {
  return Object.values(pose.joints).every((rotation) => !rotation || rotation.every((value) => Math.abs(value) < 1e-3));
}

// ---------------------------------------------------------------------------
// Query side: the observation's structured key, in exactly the words above.
// ---------------------------------------------------------------------------
const withUnknown = <T extends readonly string[]>(values: T) => [...values, "unknown"] as [...T, "unknown"];

/** JSON schema of the observation's optional `poseKey` (strict mode: every field required). */
export function poseKeyJsonSchema() {
  const e = (values: readonly string[]) => ({ type: "string", enum: withUnknown(values) });
  const arm = { type: "object", properties: { upper: e(UPPER_ARMS), elbow: e(BENDS) }, required: ["upper", "elbow"], additionalProperties: false };
  const leg = { type: "object", properties: { thigh: e(THIGHS), knee: e(BENDS) }, required: ["thigh", "knee"], additionalProperties: false };
  return {
    type: "object",
    properties: {
      stance: e(STANCES), torso: e(TORSOS), torsoTurn: e(TURNS), head: e(HEADS), headTurn: e(TURNS),
      leftArm: arm, rightArm: arm, leftLeg: leg, rightLeg: leg,
    },
    required: ["stance", "torso", "torsoTurn", "head", "headTurn", "leftArm", "rightArm", "leftLeg", "rightLeg"],
    additionalProperties: false,
  };
}

/** Plain-language definitions of the same thresholds the index uses. */
export const POSE_KEY_GUIDE = [
  "Also fill poseKey for each person with the closest listed words, judged in 3D from the subject's own point of view (left and right are the subject's own sides, never the image's; a person seen from behind has their left on the image left). Use unknown for a part you cannot see or judge; never guess a hidden part here.",
  "- stance: upright legs = both thighs straight down, knees straight; upright, knees bent = thighs down, a knee bent 30 degrees or more; stride = one thigh swung forward and the other back; one thigh raised = one thigh at or above horizontal, the other down; legs wide apart = both thighs angled out to the sides; thighs forward, knees bent / knees folded (past about 105 degrees) / legs straight = both thighs pointing forward as when seated or crouching; kneeling = both shins lying back along the ground behind the knees (sitting back on the heels included); kneeling on one knee = one shin so; legs crossed = thighs out to the sides with the shins crossing in front.",
  "- upper arm (shoulder to elbow): down; low forward / low to the side / low back = between hanging and shoulder height; forward / to the side / back / across the body = about shoulder height; raised forward / raised to the side = above shoulder height; overhead = close to straight up.",
  "- thigh (hip to knee): down; angled forward / angled back / angled to the side = between down and horizontal; forward / to the side = about horizontal; raised = above horizontal.",
  "- elbow and knee: straight = under 30 degrees from the upper bone's line; bent = 30 to 105; folded = more than 105.",
  "- torso: upright; leaning forward = about 12 to 40 degrees from vertical; bowing = more than 40; leaning back. torsoTurn: chest turned against the pelvis toward the subject's own left or right, or none.",
  "- head: level, looking down or looking up. headTurn: face turned against the chest toward the subject's own left or right, or none.",
].join("\n");

type KeyValue = string | undefined;
const pick = <T extends string>(values: readonly T[], value: KeyValue): T | null =>
  value && (values as readonly string[]).includes(value) ? value as T : null;

/** Traits from an observed key; anything unknown or unlisted becomes null. */
export function traitsFromPoseKey(key: unknown): PoseTraits | null {
  if (!key || typeof key !== "object") return null;
  const k = key as Record<string, unknown>;
  const field = (name: string): KeyValue => typeof k[name] === "string" ? k[name] as string : undefined;
  const nested = (name: string, part: string): KeyValue => {
    const value = k[name];
    if (!value || typeof value !== "object") return undefined;
    const inner = (value as Record<string, unknown>)[part];
    return typeof inner === "string" ? inner : undefined;
  };
  return {
    stance: pick(STANCES, field("stance")),
    torso: pick(TORSOS, field("torso")),
    torsoTurn: pick(TURNS, field("torsoTurn")),
    head: pick(HEADS, field("head")),
    headTurn: pick(TURNS, field("headTurn")),
    leftArm: { upper: pick(UPPER_ARMS, nested("leftArm", "upper")), elbow: pick(BENDS, nested("leftArm", "elbow")) },
    rightArm: { upper: pick(UPPER_ARMS, nested("rightArm", "upper")), elbow: pick(BENDS, nested("rightArm", "elbow")) },
    leftLeg: { thigh: pick(THIGHS, nested("leftLeg", "thigh")), knee: pick(BENDS, nested("leftLeg", "knee")) },
    rightLeg: { thigh: pick(THIGHS, nested("rightLeg", "thigh")), knee: pick(BENDS, nested("rightLeg", "knee")) },
  };
}

export const knownTraitCount = (traits: PoseTraits) => traitList(traits).filter((value) => value !== null).length;

/** A stored or seeded example's pose, checked before it can reach a prompt. */
export function parseExamplePose(value: unknown): Required<SemanticPose> | null {
  if (!value || typeof value !== "object") return null;
  const { limbs, angles } = value as { limbs?: unknown; angles?: unknown };
  if (!limbs || typeof limbs !== "object" || !angles || typeof angles !== "object") return null;
  const triple = (v: unknown, max: number): v is Vec3 =>
    Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === "number" && Number.isFinite(n) && Math.abs(n) <= max);
  const limbEntries = Object.entries(limbs);
  const angleEntries = Object.entries(angles);
  if (limbEntries.length !== LIMB_IDS.length || limbEntries.some(([id, v]) => !(LIMB_IDS as string[]).includes(id) || !triple(v, 2))) return null;
  if (angleEntries.some(([id, v]) => !ANGLE_CONTROL_IDS.includes(id) || !triple(v, 180))) return null;
  return { limbs: Object.fromEntries(limbEntries) as Record<LimbId, Vec3>, angles: Object.fromEntries(angleEntries) as Record<string, Vec3> };
}
