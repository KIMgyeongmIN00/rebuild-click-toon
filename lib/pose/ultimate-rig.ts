import { z } from "zod";

/**
 * Independent, experimental pose contract for Ultimate_Bony_rig.glb.
 * Never feed this to parsePoseState: that legacy parser rewrites modelId and
 * cannot distinguish the two rigs. No automatic Euler conversion is implied.
 */
export const ULTIMATE_RIG_VERSION = "ultimate-bony/v1" as const;
export const LEGACY_RIG_VERSION = "skinned-v3" as const;

// Canonical IDs intentionally match existing labels where meaningful, but the
// values are *not* interchangeable: the rigs have different rest poses/axes.
export const ULTIMATE_JOINTS = {
  root: { node: "Hips", label: "골반" },
  spine: { node: "Spine", label: "허리" },
  spine1: { node: "Spine1", label: "허리 2" },
  spine2: { node: "Spine2", label: "허리 3" },
  chest: { node: "Chest", label: "가슴" },
  neck: { node: "Neck", label: "목" },
  neck1: { node: "Neck1", label: "목 2" },
  head: { node: "Head", label: "머리" },
  clavicle_l: { node: "LeftShoulder", label: "왼쪽 쇄골" },
  shoulder_l: { node: "LeftUpperArm", label: "왼쪽 위팔" },
  elbow_l: { node: "LeftLowerArm", label: "왼쪽 팔꿈치" },
  wrist_l: { node: "LeftHand", label: "왼손" },
  clavicle_r: { node: "RightShoulder", label: "오른쪽 쇄골" },
  shoulder_r: { node: "RightUpperArm", label: "오른쪽 위팔" },
  elbow_r: { node: "RightLowerArm", label: "오른쪽 팔꿈치" },
  wrist_r: { node: "RightHand", label: "오른손" },
  hip_l: { node: "LeftUpperLeg", label: "왼쪽 허벅지" },
  knee_l: { node: "LeftLowerLeg", label: "왼쪽 무릎" },
  ankle_l: { node: "LeftFoot", label: "왼발" },
  toes_l: { node: "LeftToes", label: "왼발가락" },
  hip_r: { node: "RightUpperLeg", label: "오른쪽 허벅지" },
  knee_r: { node: "RightLowerLeg", label: "오른쪽 무릎" },
  ankle_r: { node: "RightFoot", label: "오른발" },
  toes_r: { node: "RightToes", label: "오른발가락" },
  thumb_l1: { node: "LeftThumb1", label: "왼쪽 엄지 1" },
  thumb_l2: { node: "LeftThumb2", label: "왼쪽 엄지 2" },
  thumb_l3: { node: "LeftThumb3", label: "왼쪽 엄지 3" },
  finger1_l1: { node: "LeftIndex1", label: "왼쪽 검지 1" },
  finger1_l2: { node: "LeftIndex2", label: "왼쪽 검지 2" },
  finger1_l3: { node: "LeftIndex3", label: "왼쪽 검지 3" },
  finger2_l1: { node: "LeftMiddle1", label: "왼쪽 중지 1" },
  finger2_l2: { node: "LeftMiddle2", label: "왼쪽 중지 2" },
  finger2_l3: { node: "LeftMiddle3", label: "왼쪽 중지 3" },
  finger3_l1: { node: "LeftRing1", label: "왼쪽 약지 1" },
  finger3_l2: { node: "LeftRing2", label: "왼쪽 약지 2" },
  finger3_l3: { node: "LeftRing3", label: "왼쪽 약지 3" },
  finger4_l1: { node: "LeftPinky1", label: "왼쪽 새끼 1" },
  finger4_l2: { node: "LeftPinky2", label: "왼쪽 새끼 2" },
  finger4_l3: { node: "LeftPinky3", label: "왼쪽 새끼 3" },
  thumb_r1: { node: "RightThumb1", label: "오른쪽 엄지 1" },
  thumb_r2: { node: "RightThumb2", label: "오른쪽 엄지 2" },
  thumb_r3: { node: "RightThumb3", label: "오른쪽 엄지 3" },
  finger1_r1: { node: "RightIndex1", label: "오른쪽 검지 1" },
  finger1_r2: { node: "RightIndex2", label: "오른쪽 검지 2" },
  finger1_r3: { node: "RightIndex3", label: "오른쪽 검지 3" },
  finger2_r1: { node: "RightMiddle1", label: "오른쪽 중지 1" },
  finger2_r2: { node: "RightMiddle2", label: "오른쪽 중지 2" },
  finger2_r3: { node: "RightMiddle3", label: "오른쪽 중지 3" },
  finger3_r1: { node: "RightRing1", label: "오른쪽 약지 1" },
  finger3_r2: { node: "RightRing2", label: "오른쪽 약지 2" },
  finger3_r3: { node: "RightRing3", label: "오른쪽 약지 3" },
  finger4_r1: { node: "RightPinky1", label: "오른쪽 새끼 1" },
  finger4_r2: { node: "RightPinky2", label: "오른쪽 새끼 2" },
  finger4_r3: { node: "RightPinky3", label: "오른쪽 새끼 3" },
} as const;

export type UltimateJointId = keyof typeof ULTIMATE_JOINTS;
const jointIds = Object.keys(ULTIMATE_JOINTS) as [UltimateJointId, ...UltimateJointId[]];
const vector = z.tuple([z.number().finite(), z.number().finite(), z.number().finite()]);

export const ultimateRigPoseSchema = z.object({
  rigVersion: z.literal(ULTIMATE_RIG_VERSION),
  // Absolute bone-local XYZ Euler angles in radians. This model's documented
  // rest rotations are identity. Missing joints remain at that rest rotation.
  rotationSpace: z.literal("bone-local-xyz-radians"),
  joints: z.partialRecord(z.enum(jointIds), vector),
}).strict();

export type UltimateRigPose = z.infer<typeof ultimateRigPoseSchema>;

export function parseUltimateRigPose(input: unknown): UltimateRigPose {
  return ultimateRigPoseSchema.parse(input);
}

export function createUltimateRigPose(): UltimateRigPose {
  return { rigVersion: ULTIMATE_RIG_VERSION, rotationSpace: "bone-local-xyz-radians", joints: {} };
}
