import { ULTIMATE_JOINTS, type UltimateJointId } from "./ultimate-rig";

/**
 * The joints the workroom offers for direct editing (개발 전달 v1.1 §6), with the
 * artist-facing names. `spine1`, `spine2` and `neck1` stay hidden: they only take
 * a share of the waist/neck turn. Unlike the brief, the ring and little fingers are
 * listed: every finger knuckle is independent (decision 2026-12-08), so 51 of 54.
 * Sides are the character's own left (`_l`) and right (`_r`).
 */
export type JointSide = "l" | "r" | "c";
export type JointGroup = "몸통" | "왼팔" | "오른팔" | "왼손" | "오른손" | "왼다리" | "오른다리";
/** root: the body's center; hinge: elbow and knee; end: wrist and ankle (hand and foot drag targets). */
export type JointKind = "root" | "rotate" | "hinge" | "end" | "finger";
export type ControlJoint = { id: UltimateJointId; label: string; group: JointGroup; side: JointSide; kind: JointKind };

export const HIDDEN_JOINTS = ["spine1", "spine2", "neck1"] as const satisfies readonly UltimateJointId[];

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
  { id: "spine", label: "허리", group: "몸통", side: "c", kind: "rotate" },
  { id: "chest", label: "가슴", group: "몸통", side: "c", kind: "rotate" },
  { id: "neck", label: "목", group: "몸통", side: "c", kind: "rotate" },
  { id: "head", label: "머리", group: "몸통", side: "c", kind: "rotate" },
  ...sided("l"),
  ...sided("r"),
];

const byId = new Map(CONTROL_JOINTS.map((joint) => [joint.id, joint]));

export function controlJoint(id: string | null | undefined): ControlJoint | null {
  return id ? byId.get(id as UltimateJointId) ?? null : null;
}

/** "왼팔 · 팔꿈치". Hidden joints fall back to the rig's own label. */
export function jointDisplayName(id: UltimateJointId): string {
  const joint = byId.get(id);
  return joint ? `${joint.group} · ${joint.label}` : ULTIMATE_JOINTS[id].label;
}

/** Every joint "부위 초기화" resets with this group, hidden helpers included. */
export function groupJoints(group: JointGroup): UltimateJointId[] {
  const ids = CONTROL_JOINTS.filter((joint) => joint.group === group).map((joint) => joint.id);
  return group === "몸통" ? [...ids, ...HIDDEN_JOINTS] : ids;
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
