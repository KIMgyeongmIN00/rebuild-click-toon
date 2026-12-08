import { ULTIMATE_JOINTS, type UltimateJointId } from "./ultimate-rig";

/**
 * The joints the workroom offers for direct editing, with the artist-facing names.
 * Every rig joint is listed (54 of 54): the mannequin bends at each of them, so the
 * list matches the model (2026-12-09; the brief hid `spine1`, `spine2` and `neck1`).
 * Every finger knuckle is independent (decision 2026-12-08). Sides are the
 * character's own left (`_l`) and right (`_r`).
 */
export type JointSide = "l" | "r" | "c";
export type JointGroup = "몸통" | "왼팔" | "오른팔" | "왼손" | "오른손" | "왼다리" | "오른다리";
/** root: the body's center; hinge: elbow and knee; end: wrist and ankle (hand and foot drag targets). */
export type JointKind = "root" | "rotate" | "hinge" | "end" | "finger";
export type ControlJoint = { id: UltimateJointId; label: string; group: JointGroup; side: JointSide; kind: JointKind };

const FINGERS = [["thumb", "엄지"], ["finger1", "검지"], ["finger2", "중지"], ["finger3", "약지"], ["finger4", "새끼"]] as const;

function sided(side: "l" | "r"): ControlJoint[] {
  const arm: JointGroup = side === "l" ? "왼팔" : "오른팔";
  const hand: JointGroup = side === "l" ? "왼손" : "오른손";
  const leg: JointGroup = side === "l" ? "왼다리" : "오른다리";
  const j = (base: string) => `${base}_${side}` as UltimateJointId;
  return [
    { id: j("clavicle"), label: "쇄골", group: arm, side, kind: "rotate" },
    { id: j("shoulder"), label: "어깨", group: arm, side, kind: "rotate" },
    { id: j("elbow"), label: "팔꿈치", group: arm, side, kind: "hinge" },
    { id: j("wrist"), label: "손목", group: arm, side, kind: "end" },
    ...FINGERS.flatMap(([base, name]) => [1, 2, 3].map((knuckle): ControlJoint => ({
      id: `${base}_${side}${knuckle}` as UltimateJointId, label: `${name} ${knuckle}`, group: hand, side, kind: "finger",
    }))),
    { id: j("hip"), label: "골반", group: leg, side, kind: "rotate" },
    { id: j("knee"), label: "무릎", group: leg, side, kind: "hinge" },
    { id: j("ankle"), label: "발목", group: leg, side, kind: "end" },
    { id: j("toes"), label: "발가락", group: leg, side, kind: "rotate" },
  ];
}

export const CONTROL_JOINTS: readonly ControlJoint[] = [
  { id: "root", label: "엉덩이", group: "몸통", side: "c", kind: "root" },
  // Bottom to top as the trunk pieces stack: three waist joints, the chest, two neck joints.
  { id: "spine", label: "허리 1", group: "몸통", side: "c", kind: "rotate" },
  { id: "spine1", label: "허리 2", group: "몸통", side: "c", kind: "rotate" },
  { id: "spine2", label: "허리 3", group: "몸통", side: "c", kind: "rotate" },
  { id: "chest", label: "가슴", group: "몸통", side: "c", kind: "rotate" },
  { id: "neck", label: "목 1", group: "몸통", side: "c", kind: "rotate" },
  { id: "neck1", label: "목 2", group: "몸통", side: "c", kind: "rotate" },
  { id: "head", label: "머리", group: "몸통", side: "c", kind: "rotate" },
  ...sided("l"),
  ...sided("r"),
];

const byId = new Map(CONTROL_JOINTS.map((joint) => [joint.id, joint]));

export function controlJoint(id: string | null | undefined): ControlJoint | null {
  return id ? byId.get(id as UltimateJointId) ?? null : null;
}

/** "왼팔 · 팔꿈치"; an unknown ID falls back to the rig's own label. */
export function jointDisplayName(id: UltimateJointId): string {
  const joint = byId.get(id);
  return joint ? `${joint.group} · ${joint.label}` : ULTIMATE_JOINTS[id].label;
}

/** Every joint "부위 초기화" resets with this group. */
export function groupJoints(group: JointGroup): UltimateJointId[] {
  return CONTROL_JOINTS.filter((joint) => joint.group === group).map((joint) => joint.id);
}

/**
 * How big a joint's point is on the canvas (개발 전달 v1.1 §4): `end` for the hand and foot
 * drag targets and the body's center, `main` for head, chest, shoulders, elbows and knees,
 * `aux` for the waist, neck, collarbones, hips and toes, `finger` for knuckles.
 */
export type DotTier = "end" | "main" | "aux" | "finger";
export function dotTier(id: UltimateJointId): DotTier {
  const kind = byId.get(id)?.kind;
  if (kind === "finger") return "finger";
  if (kind === "root" || kind === "end") return "end";
  if (kind === "hinge" || id === "head" || id === "chest" || id.startsWith("shoulder_")) return "main";
  return "aux";
}

/**
 * Display direction of a bend slider: -1 when the stored value bends the joint toward
 * negative degrees (the left elbow and left knuckles), so every bend slider starts
 * straight (0°) at its left end. Stored values keep their sign.
 */
export function bendDirection(id: UltimateJointId, axis: number): 1 | -1 {
  const left = /_l\d?$/.test(id);
  if (id === "elbow_l" && axis === 1) return -1;
  if (left && axis === 2 && byId.get(id)?.kind === "finger") return -1;
  return 1;
}

/** "어깨를", "골반을": the object particle that fits the word's last syllable. */
export function withObjectParticle(word: string): string {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  const final = code >= 0 && code <= 11171 && code % 28 !== 0;
  return `${word}${final ? "을" : "를"}`;
}

/** The hand a joint belongs to, for the hand shape tools: arm and hand joints pick their side. */
export function handSideOf(id: string | null | undefined): "l" | "r" | null {
  const joint = controlJoint(id);
  if (!joint || joint.side === "c") return null;
  return ["왼팔", "오른팔", "왼손", "오른손"].includes(joint.group) ? joint.side : null;
}
