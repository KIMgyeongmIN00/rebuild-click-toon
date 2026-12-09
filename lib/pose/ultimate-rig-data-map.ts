import { ULTIMATE_JOINTS, ULTIMATE_RIG_VERSION, type UltimateJointId } from "./ultimate-rig";
import { ULTIMATE_JOINT_LIMITS, type JointLimits } from "./ultimate-rig-limits";

/**
 * The photo model keeps the clavicle and toe ranges it was tuned with. The editor widened them on
 * 2026-12-09 (분석 문서 5장 질문 3); the prompt follows only after a check with real photos.
 * The prompt stays byte-for-byte as before (scripts/fixtures/reference-pose-prompts-off.json); a toe
 * curl above the editor's +30 is clamped by the editor's limits like any other value.
 */
const PHOTO_RANGES: Partial<Record<UltimateJointId, JointLimits>> = {
  clavicle_l: [[-15, 15], [-20, 20], [-20, 20]],
  clavicle_r: [[-15, 15], [-20, 20], [-20, 20]],
  toes_l: [[-20, 45], [0, 0], [0, 0]],
  toes_r: [[-20, 45], [0, 0], [0, 0]],
};

/**
 * Image-to-pose data map for ultimate-bony/v1.
 *
 * A language model is unreliable at composing local XYZ Euler angles, so it is
 * never asked for them. Every one of the 54 editable joints is driven in one of
 * two ways, and code converts the answer to rig rotations:
 *  - limb: the model states where the bone points in the figure frame;
 *  - angle control: the model states side-independent semantic degrees, which
 *    are distributed over one or more joints.
 * Axis signs were measured on the GLB (scripts/test-ultimate-rig-data-map.cjs).
 * Ranges come from the experimental editor limits; anchors and naturalness
 * rules are authoring guidance, not anatomical or rigger-approved facts.
 */
export const RIG_DATA_MAP_SCHEMA = "clicktoon.rig-data-map/v1" as const;

export type Vec3 = [number, number, number];
type Side = "l" | "r";
const SIDES: Side[] = ["l", "r"];
const sideName = (side: Side) => (side === "l" ? "left" : "right");

/** Nearest editable ancestor. Every rest rotation on these chains is identity. */
export function parentJoint(id: UltimateJointId): UltimateJointId | null {
  const fixed: Partial<Record<UltimateJointId, UltimateJointId | null>> = {
    root: null, spine: "root", spine1: "spine", spine2: "spine1", chest: "spine2", neck: "chest", neck1: "neck", head: "neck1",
  };
  if (id in fixed) return fixed[id]!;
  const side = id.includes("_l") ? "l" : "r";
  const j = (name: string) => `${name}_${side}` as UltimateJointId;
  if (id.startsWith("clavicle_")) return "chest";
  if (id.startsWith("shoulder_")) return j("clavicle");
  if (id.startsWith("elbow_")) return j("shoulder");
  if (id.startsWith("wrist_")) return j("elbow");
  if (id.startsWith("hip_")) return "root";
  if (id.startsWith("knee_")) return j("hip");
  if (id.startsWith("ankle_")) return j("knee");
  if (id.startsWith("toes_")) return j("ankle");
  const segment = Number(id.at(-1));
  return segment === 1 ? j("wrist") : (`${id.slice(0, -1)}${segment - 1}` as UltimateJointId);
}

// ---------------------------------------------------------------------------
// Limbs: direction-driven bones.
// ---------------------------------------------------------------------------
export type LimbId = `${"shoulder" | "elbow" | "hip" | "knee"}_${Side}`;
export type LimbControl = {
  label: string;
  /** Unit direction from this joint to its child joint at rest, figure frame. */
  rest: Vec3;
  /** Direction in a relaxed standing pose, as an anchor for the model. */
  relaxed: Vec3;
  note: string;
};

const limb = (label: string, rest: Vec3, relaxed: Vec3, note: string): LimbControl => ({ label, rest, relaxed, note });
export const LIMB_CONTROLS = Object.fromEntries(SIDES.flatMap((side) => {
  const s = side === "l" ? 1 : -1;
  const name = sideName(side);
  return [
    [`shoulder_${side}`, limb(`${name} upper arm, shoulder to elbow`, [s, 0, 0], [0.2 * s, -0.98, 0], "Hanging at the side is down, not the sideways T-pose rest.")],
    [`elbow_${side}`, limb(`${name} forearm, elbow to wrist`, [s, 0, 0], [0.2 * s, -0.96, 0.17], "Hinge: 0-145 degrees away from the upper arm's line, never bending backwards.")],
    [`hip_${side}`, limb(`${name} thigh, hip to knee`, [0, -1, 0], [0, -1, 0], "Forward up to about 100 degrees, backward about 35, sideways about 45.")],
    [`knee_${side}`, limb(`${name} shin, knee to ankle`, [0, -0.99841, -0.05637], [0, -1, -0.06], "Hinge: the shin folds only backwards relative to the thigh, 0-145 degrees.")],
  ] as [LimbId, LimbControl][];
})) as Record<LimbId, LimbControl>;

/** [upper, lower] solved together so the hinge plane and upper twist agree. */
export const LIMB_CHAINS: [LimbId, LimbId][] = SIDES.flatMap((side) => [
  [`shoulder_${side}`, `elbow_${side}`], [`hip_${side}`, `knee_${side}`],
] as [LimbId, LimbId][]);

// ---------------------------------------------------------------------------
// Angle controls: semantic degrees, one channel per local axis (X, Y, Z).
// local degrees = sign * semantic degrees * member share.
// ---------------------------------------------------------------------------
export type Channel = { name: string; sign: 1 | -1; positive: string; anchors?: string };
type Channels = [Channel | null, Channel | null, Channel | null];
export type AngleControl = {
  label: string;
  channels: Channels;
  members: { joint: UltimateJointId; share: Vec3 }[];
  note?: string;
};

const ch = (name: string, sign: 1 | -1, positive: string, anchors?: string): Channel => ({ name, sign, positive, ...(anchors ? { anchors } : {}) });
const even = (joints: UltimateJointId[]) => joints.map((joint) => ({ joint, share: [1 / joints.length, 1 / joints.length, 1 / joints.length] as Vec3 }));
const center = (bend: string, anchors: [string, string, string]): Channels => [
  ch(bend, 1, "forward and down, toward the subject's front", anchors[0]),
  ch("turn", 1, "rotates to face the subject's own left", anchors[1]),
  ch("lean", -1, "tips sideways toward the subject's own left", anchors[2]),
];

function sidedControls(side: Side): [string, AngleControl][] {
  const out = side === "l" ? 1 : -1; // local sign of "away from the body midline / upward" on mirrored axes
  const name = sideName(side);
  const j = (joint: string) => `${joint}_${side}` as UltimateJointId;
  const digit = (prefix: string): AngleControl["members"] => [
    { joint: `${prefix}_${side}1` as UltimateJointId, share: [0, 1, 1] },
    { joint: `${prefix}_${side}2` as UltimateJointId, share: [0, 0, 1] },
    { joint: `${prefix}_${side}3` as UltimateJointId, share: [0, 0, 1] },
  ];
  const fingers = ["index", "middle", "ring", "little"].map((finger, index): [string, AngleControl] => [`finger${index + 1}_${side}`, {
    label: `${name} ${finger} finger`,
    channels: [null, ch("spread", -out as 1 | -1, "tilts toward the thumb side"), ch("curl", -out as 1 | -1, "each of the three knuckles folds this much toward the palm", "0 straight, 25 relaxed, 90 fist")],
    members: digit(`finger${index + 1}`),
  }]);
  return [
    [`clavicle_${side}`, {
      label: `${name} shoulder girdle`,
      channels: [null, ch("forward", -out as 1 | -1, "shoulder rolls forward; negative pulls it back"), ch("shrug", out as 1 | -1, "shoulder lifts toward the ear; negative drops", "0 neutral, 15 shrugged; arms overhead usually add about 10")],
      members: [{ joint: j("clavicle"), share: [0, 1, 1] }],
    }],
    [`wrist_${side}`, {
      label: `${name} hand relative to its forearm`,
      channels: [
        ch("twist", 1, "thumb side rolls down and inward (pronation)"),
        ch("side", -out as 1 | -1, "hand tilts toward its thumb side; negative toward the little finger"),
        ch("extend", out as 1 | -1, "hand bends toward the back of the hand; negative flexes toward the palm", "0 in line with the forearm, 45 pushing against a wall, -40 limp"),
      ],
      members: [{ joint: j("wrist"), share: [1, 1, 1] }],
    }],
    [`ankle_${side}`, {
      label: `${name} foot relative to its shin`,
      channels: [
        ch("point", 1, "toes point away from the shin; negative pulls the toes up toward the shin", "0 foot at a right angle to the shin, 40 pointed or tiptoe, -25 deep squat with a flat foot"),
        ch("turnOut", out as 1 | -1, "toes rotate outward, away from the other foot"),
        ch("rollOut", out as 1 | -1, "sole tilts to face outward"),
      ],
      members: [{ joint: j("ankle"), share: [1, 1, 1] }],
      note: "A planted flat foot stays level: when the shin leans forward over it, point is negative by about that lean.",
    }],
    [`toes_${side}`, {
      label: `${name} toes`,
      channels: [ch("curl", 1, "toes curl downward; negative bends them up, as when the heel is raised on the ball of the foot"), null, null],
      members: [{ joint: j("toes"), share: [1, 0, 0] }],
    }],
    [`thumb_${side}`, {
      label: `${name} thumb`,
      channels: [
        ch("tuck", 1, "thumb tip swings down and under the palm"),
        ch("spread", -out as 1 | -1, "thumb moves away from the index finger"),
        ch("curl", -out as 1 | -1, "each thumb joint drops toward the palm side, down and back toward the wrist", "0 straight, 15 relaxed, 50 wrapped into a fist"),
      ],
      members: digit("thumb").map((member, index) => (index === 0 ? { ...member, share: [1, 1, 1] as Vec3 } : member)),
      note: "Thumb axes are provisional in this rig; report the thumb only when it is unmistakable.",
    }],
    ...fingers,
  ];
}

export const ANGLE_CONTROLS: Record<string, AngleControl> = Object.fromEntries([
  ["root", {
    label: "pelvis",
    channels: center("pitch", ["0 upright, 30 whole body tipping forward", "0; use camera.azimuthDegrees for which way the figure faces", "0 level, 10 hip dropped on the subject's left"]),
    members: [{ joint: "root", share: [1, 1, 1] }],
    note: "Rotates the entire figure. Omit unless the pelvis itself is clearly tilted.",
  }],
  ["torso", {
    label: "spine from waist to chest, relative to the pelvis",
    channels: center("bend", ["0 upright, 20 slight stoop, 60 deep bow, -30 arching back", "0 chest square to the pelvis, 40 strong twist", "0 upright, 20 side bend"]),
    members: even(["spine", "spine1", "spine2", "chest"]),
    note: "Spread evenly over four spine joints, giving a smooth curve.",
  }],
  ["head", {
    label: "neck and head, relative to the chest",
    channels: center("nod", ["0 level, 30 looking down, -30 looking up", "0 facing where the chest faces, 60 looking over the shoulder", "0 upright, 20 head cocked"]),
    members: even(["neck", "neck1", "head"]),
    note: "When the torso bends but the face still looks ahead, nod is negative to compensate.",
  }],
  ...SIDES.flatMap(sidedControls),
] as [string, AngleControl][]);

/** Semantic range of one channel in degrees, or null for an unused axis. */
export function channelRange(control: AngleControl, axis: 0 | 1 | 2): [number, number] | null {
  const channel = control.channels[axis];
  if (!channel) return null;
  let low = -Infinity, high = Infinity;
  for (const { joint, share } of control.members) {
    if (!share[axis]) continue;
    const [min, max] = (PHOTO_RANGES[joint] ?? ULTIMATE_JOINT_LIMITS[joint])[axis];
    const [a, b] = channel.sign === 1 ? [min, max] : [-max, -min];
    low = Math.max(low, a / share[axis]);
    high = Math.min(high, b / share[axis]);
  }
  return [Math.round(low), Math.round(high)];
}

export const NATURALNESS_RULES = [
  "Left and right always mean the subject's own sides, never the image's. Decide which way the subject faces first.",
  "The rig's rest is a T-pose. An arm that simply hangs must be reported as pointing down; a part left out keeps whatever pose the figure already has, which is rarely what the image shows.",
  "Report where each bone points in 3D, not its 2D image direction. A limb that looks short is foreshortened: give it a forward or backward component instead of shortening it.",
  "Elbows and knees are hinges. The forearm may deviate 0-145 degrees from the upper arm; the shin folds only backwards from the thigh. A straight limb repeats its parent's direction.",
  "A standing, weight-bearing leg is close to straight down. Seated thighs point forward and slightly down with shins hanging down. Kneeling shins point backward.",
  "Keep the body balanced over its support: a leaning torso is normally countered by the pelvis, a leg or an arm.",
  "The torso's bend, turn and lean are relative to the pelvis and the head's are relative to the chest, so do not add the same rotation twice.",
  "Mirror-symmetric poses use the same angle-control values on both sides and limb directions that differ only in the sign of the first (left) component.",
  "Report fingers and toes only when they are large and clear in the image. Relaxed fingers curl about 25 degrees and are never perfectly straight.",
  "When a limb, the torso or the head is hidden or cropped, infer the most natural continuation of the visible pose: a hidden leg of a crouching figure is folded like the visible one, a hidden arm hangs or mirrors the other.",
];

/** Every editable joint is driven by exactly one control. */
export function jointControl(id: UltimateJointId): { kind: "limb" | "angles"; control: string } {
  if (id in LIMB_CONTROLS) return { kind: "limb", control: id };
  for (const [control, definition] of Object.entries(ANGLE_CONTROLS)) {
    if (definition.members.some((member) => member.joint === id)) return { kind: "angles", control };
  }
  throw new Error(`No control drives ${id}`);
}

export const LIMB_IDS = Object.keys(LIMB_CONTROLS) as [LimbId, ...LimbId[]];
export const ANGLE_CONTROL_IDS = Object.keys(ANGLE_CONTROLS) as [string, ...string[]];
/** Body parts a model observes and reports: limbs first, then angle controls. */
export const POSE_PART_IDS = [...LIMB_IDS, ...ANGLE_CONTROL_IDS] as [string, ...string[]];

/** Compact, model-facing rendering of the map. */
export function rigDataMapPrompt(): string {
  const limbs = LIMB_IDS.map((id) => {
    const { label, rest, relaxed, note } = LIMB_CONTROLS[id];
    return `- ${id}: ${label}. T-pose rest ${JSON.stringify(rest)}, relaxed standing ${JSON.stringify(relaxed)}. ${note}`;
  });
  const angles = ANGLE_CONTROL_IDS.map((id) => {
    const control = ANGLE_CONTROLS[id];
    const channels = control.channels.map((channel, axis) => {
      if (!channel) return "unused (send 0)";
      const [min, max] = channelRange(control, axis as 0 | 1 | 2)!;
      return `${channel.name} ${min}..${max}: positive ${channel.positive}${channel.anchors ? ` (${channel.anchors})` : ""}`;
    });
    const joints = control.members.map((member) => ULTIMATE_JOINTS[member.joint].node).join("+");
    return `- ${id}: ${control.label} [${joints}]. degrees = [${channels.join(" | ")}].${control.note ? ` ${control.note}` : ""}`;
  });
  return [
    `RIG DATA MAP ${RIG_DATA_MAP_SCHEMA} for ${ULTIMATE_RIG_VERSION}. You never output rig rotations; code converts your answer.`,
    "FIGURE FRAME: directions are [left, up, forward] from the subject's own point of view, with the pelvis facing forward and the ground below: +left is the subject's own left, +up is against gravity, +forward is where the pelvis faces. The camera does not change this frame; report the camera separately.",
    "LIMBS (answer with a direction vector in the figure frame; it need not be normalized):",
    ...limbs,
    "ANGLE CONTROLS (answer with three numbers in degrees, in the listed channel order; every value is 0 at the T-pose rest and has the same meaning on both sides):",
    ...angles,
    "NATURALNESS RULES:",
    ...NATURALNESS_RULES.map((rule) => `- ${rule}`),
  ].join("\n");
}
