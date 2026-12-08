import { ULTIMATE_JOINTS, type UltimateJointId, type UltimateRigPose } from "./ultimate-rig";
import { clampUltimateRotation } from "./ultimate-rig-limits";
import { ULTIMATE_RIG_PRESETS, ultimatePoseForPreset } from "./ultimate-rig-presets";

/**
 * Whole-pose tools for the workroom's mannequin panel (개발 전달 v1.1 §7): mirror,
 * flip, reset to the standing pose and hand shapes. Pure functions on the stored
 * pose (bone-local XYZ Euler, radians); they never add fields to it.
 */
type Rotation = [number, number, number];
const ids = Object.keys(ULTIMATE_JOINTS) as UltimateJointId[];

/** `shoulder_l` ↔ `shoulder_r`, `finger2_l3` ↔ `finger2_r3`; center joints stay. */
export function mirrorJointId(id: UltimateJointId): UltimateJointId {
  const swapped = id.replace(/_([lr])(\d?)$/, (_, side: string, knuckle: string) => `_${side === "l" ? "r" : "l"}${knuckle}`);
  return swapped as UltimateJointId;
}

/**
 * The same rotation seen in a mirror across the body's midline (YZ plane). This
 * rig's rest rotations are identity and left/right symmetric, so the mirror
 * quaternion (x, −y, −z, w) is exactly the Euler [x, −y, −z].
 */
export function mirrorRotation([x, y, z]: readonly [number, number, number]): Rotation {
  return [x, -y || 0, -z || 0];
}

function withJoints(pose: UltimateRigPose, joints: UltimateRigPose["joints"]): UltimateRigPose {
  return { ...pose, joints };
}

/** One side copied onto the other, mirrored. A joint at rest on the source side resets on the target. */
export function copySide(pose: UltimateRigPose, from: "l" | "r"): UltimateRigPose {
  const joints = { ...pose.joints };
  for (const id of ids) {
    if (!new RegExp(`_${from}\\d?$`).test(id)) continue;
    const target = mirrorJointId(id);
    const source = pose.joints[id];
    if (source) joints[target] = mirrorRotation(source);
    else delete joints[target];
  }
  return withJoints(pose, joints);
}

/** Left and right swapped and every joint mirrored. Flipping twice gives the pose back. */
export function flipPose(pose: UltimateRigPose): UltimateRigPose {
  const joints: UltimateRigPose["joints"] = {};
  for (const id of ids) {
    const source = pose.joints[mirrorJointId(id)];
    if (source) joints[id] = mirrorRotation(source);
  }
  return withJoints(pose, joints);
}

const basePreset = ULTIMATE_RIG_PRESETS.find((preset) => preset.id === "base");
if (!basePreset) throw new Error("Missing the base standing preset");

/** "기본 서기": arms down. The reset target of the mannequin panel; the first scene stays a T pose. */
export function basePose(): UltimateRigPose {
  return ultimatePoseForPreset(basePreset!);
}

/** These joints back to the standing pose; the rest of the pose stays. */
export function resetJoints(pose: UltimateRigPose, reset: readonly UltimateJointId[]): UltimateRigPose {
  const base = basePose().joints;
  const joints = { ...pose.joints };
  for (const id of reset) {
    const value = base[id];
    if (value) joints[id] = [...value];
    else delete joints[id];
  }
  return withJoints(pose, joints);
}

// ── Hands ────────────────────────────────────────────────────────────────

export const HAND_DIGITS = ["thumb", "finger1", "finger2", "finger3", "finger4"] as const;
export type HandDigit = (typeof HAND_DIGITS)[number];
/** Curl toward the palm per knuckle (1, 2, 3), degrees. Negative lifts the digit back. */
export type HandShape = Record<HandDigit, readonly [number, number, number]>;

/**
 * Hand shape presets. Thumb, index and middle follow the brief's table (§7); the
 * ring and little fingers are set on their own (they do not follow the middle
 * finger, decision 2026-12-08). Values are a curl per knuckle, mapped to the rig's
 * curl axis (local Z, left −, right +) by {@link applyHandShape}.
 */
export const HAND_SHAPES = [
  { id: "open", label: "편 손", shape: { thumb: [5, 5, 0], finger1: [3, 3, 2], finger2: [4, 4, 3], finger3: [5, 5, 3], finger4: [6, 6, 4] } },
  { id: "fist", label: "주먹", shape: { thumb: [35, 40, 30], finger1: [85, 95, 70], finger2: [88, 95, 70], finger3: [90, 95, 70], finger4: [90, 95, 70] } },
  { id: "point", label: "가리키기", shape: { thumb: [35, 40, 30], finger1: [0, 0, 0], finger2: [88, 95, 70], finger3: [90, 95, 70], finger4: [90, 95, 70] } },
  { id: "thumbs_up", label: "엄지척", shape: { thumb: [-30, -10, 0], finger1: [85, 95, 70], finger2: [88, 95, 70], finger3: [90, 95, 70], finger4: [90, 95, 70] } },
  { id: "grip", label: "잡기", shape: { thumb: [20, 22, 15], finger1: [40, 45, 35], finger2: [45, 50, 40], finger3: [48, 52, 42], finger4: [50, 55, 45] } },
] as const satisfies readonly { id: string; label: string; shape: HandShape }[];

const OPEN = HAND_SHAPES[0].shape;
const FIST = HAND_SHAPES[1].shape;
const DEG = Math.PI / 180;
/** The rig's curl axis: local Z, toward the palm is − on the left hand and + on the right. */
const curlSign = (side: "l" | "r") => (side === "l" ? -1 : 1);
const knuckleId = (digit: HandDigit, side: "l" | "r", knuckle: number) => `${digit}_${side}${knuckle}` as UltimateJointId;

/**
 * Sets every knuckle of the hand to the shape, as a complete replacement of that
 * knuckle (spread and twist go back to 0). `limit` clamps to the joint limits,
 * like every other edit while "관절 회전 제한" is on.
 */
export function applyHandShape(pose: UltimateRigPose, side: "l" | "r", shape: HandShape, limit = true): UltimateRigPose {
  const joints = { ...pose.joints };
  for (const digit of HAND_DIGITS) {
    shape[digit].forEach((curl, index) => {
      const id = knuckleId(digit, side, index + 1);
      const rotation: Rotation = [0, 0, curl * DEG * curlSign(side) || 0];
      joints[id] = limit ? clampUltimateRotation(id, rotation) : rotation;
    });
  }
  return withJoints(pose, joints);
}

/** 쥐기: 0 = 편 손, 1 = 주먹, every knuckle in between. */
export function gripShape(amount: number): HandShape {
  const t = Math.max(0, Math.min(1, amount));
  return Object.fromEntries(HAND_DIGITS.map((digit) => [digit, OPEN[digit].map((open, index) => open + (FIST[digit][index] - open) * t)])) as unknown as HandShape;
}

/** How closed the hand is now, 0…1, read from the four fingers' curl (the thumb varies by shape). */
export function handGrip(pose: UltimateRigPose, side: "l" | "r"): number {
  let sum = 0;
  let count = 0;
  for (const digit of HAND_DIGITS) {
    if (digit === "thumb") continue;
    for (let index = 0; index < 3; index++) {
      const z = pose.joints[knuckleId(digit, side, index + 1)]?.[2] ?? 0;
      const curl = z / DEG * curlSign(side);
      sum += (curl - OPEN[digit][index]) / (FIST[digit][index] - OPEN[digit][index]);
      count++;
    }
  }
  return Math.max(0, Math.min(1, sum / count));
}
