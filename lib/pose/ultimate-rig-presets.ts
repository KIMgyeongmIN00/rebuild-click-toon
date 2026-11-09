import { createUltimateRigPose, type UltimateJointId, type UltimateRigPose } from "./ultimate-rig";
import { clampUltimateRotation } from "./ultimate-rig-limits";

type Rotation = [number, number, number];
type Degrees = Partial<Record<UltimateJointId, Rotation>>;
type Group = "서기" | "앉기" | "이동" | "액션" | "제스처" | "일상";
export type UltimateRigPreset = { id: string; label: string; group: Group; joints: Degrees };
export const ULTIMATE_PRESET_GROUPS: Group[] = ["서기", "앉기", "이동", "액션", "제스처", "일상"];

// These are authored for the Ultimate rig, in degrees, not conversions of stored
// legacy poses. Upper arms extend along +X/-X, hips down -Y and toes forward +Z.
// Exact contacts and props remain artist-adjustable; limits are experimental.
function arm(side: "l" | "r", up: number, forward = 0, bend = 0): Degrees {
  const sign = side === "l" ? 1 : -1;
  return { [`shoulder_${side}`]: [0, -forward * sign, up * sign], [`elbow_${side}`]: [0, -bend * sign, 0] };
}
const arms = (up: number, forward = 0, bend = 0): Degrees => ({ ...arm("l", up, forward, bend), ...arm("r", up, forward, bend) });
function leg(side: "l" | "r", forward = 0, bend = 0, spread = 0, ankle = 0): Degrees {
  return { [`hip_${side}`]: [-forward, 0, spread * (side === "l" ? 1 : -1)], [`knee_${side}`]: [bend, 0, 0], [`ankle_${side}`]: [ankle, 0, 0] };
}
const legs = (forward = 0, bend = 0, spread = 0, ankle = 0): Degrees => ({ ...leg("l", forward, bend, spread, ankle), ...leg("r", forward, bend, spread, ankle) });
const torso = (bend = 0, turn = 0, tilt = 0): Degrees => ({ spine: [bend, turn, tilt] });
const head = (nod = 0, turn = 0, tilt = 0): Degrees => ({ head: [nod, turn, tilt] });
const p = (id: string, label: string, group: Group, joints: Degrees): UltimateRigPreset => ({ id, label, group, joints });

/** Each legacy built-in has a separately authored, approximate Ultimate pose. */
export const ULTIMATE_RIG_PRESETS: UltimateRigPreset[] = [
  p("tpose", "T 포즈", "서기", {}),
  p("base", "기본 서기", "서기", arms(-78, 0, 10)),
  p("attention", "차렷", "서기", arms(-86, 0, 4)),
  p("relaxed", "편하게 서기", "서기", { ...arms(-72, -4, 20), ...head(0, -8) }),
  p("contrapposto", "짝다리", "서기", { ...arm("l", -70, 0, 24), ...arm("r", -76, 0, 14), ...leg("l", -4, 14, 7), ...leg("r", 2, 0, 2), ...head(0, 10, -6) }),
  p("arms_crossed", "팔짱", "서기", { ...arms(-30, 40, 112), ...head(4, -6) }),
  p("hands_hips", "허리에 손", "서기", { ...arms(-58, -14, 98), ...legs(0, 0, 7) }),
  p("hands_behind", "뒷짐", "서기", { ...arms(-70, -34, 64), ...head(-4) }),
  p("open_arms", "팔 벌리기", "서기", { ...arms(6, 26, 12), ...torso(-8), ...head(-6) }),
  p("lean_back", "젖히기", "서기", { ...arms(-62, -18, 24), ...torso(-15), ...legs(-10), ...head(-15) }),
  p("sit", "의자에 앉기", "앉기", { ...legs(95, 100, 8), ...arms(-70, 12, 38) }),
  p("sit_relaxed", "기대어 앉기", "앉기", { ...torso(-14), ...leg("l", 84, 84, 16), ...leg("r", 84, 94, 16), ...arms(-62, -14, 48), ...head(-6, -8) }),
  p("sit_floor", "양반다리", "앉기", { ...legs(68, 112, 40), ...arms(-64, 16, 52) }),
  p("kneel", "무릎 꿇기", "앉기", { ...legs(14, 116, 5, -35), ...arms(-74, 8, 22) }),
  p("kneel_one", "한쪽 무릎", "앉기", { ...leg("l", 90, 90, 10), ...leg("r", 12, 114, 4, -35), ...arm("l", -64, 18, 50), ...arm("r", -72, 8, 26), ...head(-6) }),
  p("squat", "쪼그려 앉기", "앉기", { ...torso(20), ...legs(100, 116, 20, 26), ...arms(-52, 34, 68), ...head(10) }),
  p("walk", "걷기", "이동", { ...leg("l", 26, 14, 3, 8), ...leg("r", -20, 30, 3, -12), ...arm("l", -74, -20, 24), ...arm("r", -74, 22, 24) }),
  p("run", "달리기", "이동", { ...torso(16, -8), ...leg("l", 56, 76, 4, 12), ...leg("r", -35, 46, 4, -22), ...arm("l", -66, -46, 82), ...arm("r", -66, 48, 86), ...head(-10) }),
  p("sprint", "전력질주", "이동", { ...torso(20, -10), ...leg("l", 82, 94, 4, 16), ...leg("r", -35, 62, 4, -32), ...arm("l", -58, -62, 96), ...arm("r", -58, 66, 100), ...head(-15) }),
  p("jump", "점프", "이동", { ...arms(88, 10, 16), ...leg("l", 44, 70, 12, -24), ...leg("r", 32, 56, 12, -24), ...head(-14) }),
  p("land", "착지", "이동", { ...torso(20, 10), ...leg("l", 94, 106, 24, 22), ...leg("r", 58, 82, 18, 16), ...arm("l", -46, 62, 28), ...arm("r", -88, -30, 44), ...head(10, -12) }),
  p("climb", "기어오르기", "이동", { ...torso(12, 12), ...arm("l", 96, 14, 22), ...arm("r", 40, 30, 76), ...leg("l", 72, 86, 26), ...leg("r", 12, 32, 8), ...head(-15) }),
  p("action", "액션", "액션", { ...torso(10, 15), ...arm("l", 78, -16, 78), ...arm("r", -72, -34, 30), ...leg("l", -24, 20, 5), ...leg("r", 34, 68, 5), ...head(0, -15) }),
  p("dynamic", "다이나믹", "액션", { ...torso(-12, -20, -8), ...arm("l", 102, 18, 48), ...arm("r", -84, -48, 68), ...leg("l", 58, 88, 10), ...leg("r", -28, 24, 8), ...head(-8, 20) }),
  p("punch", "펀치", "액션", { ...torso(0, -20), ...arm("r", -14, 88, 6), ...arm("l", -56, -22, 96), ...leg("l", -18, 22, 8), ...leg("r", 24, 40, 10), ...head(0, -10) }),
  p("kick", "하이킥", "액션", { ...torso(-15, 12), ...leg("r", 100, 12, 14, -18), ...leg("l", -12, 16, 6), ...arm("l", -30, 52, 44), ...arm("r", -46, -38, 36), ...head(-8, 8) }),
  p("guard", "가드", "액션", { ...torso(10, 14), ...arm("l", -34, 44, 110), ...arm("r", -30, 50, 114), ...leg("l", -16, 30, 10), ...leg("r", 18, 42, 12), ...head(-6, -12) }),
  p("sword", "검 내려베기", "액션", { ...torso(10, 14), ...arms(78, 28, 56), ...leg("l", 28, 46, 14), ...leg("r", -24, 18, 10), ...head(-8, 6) }),
  p("bow_shoot", "활 쏘기", "액션", { ...torso(0, 20), ...arm("l", -6, 84, 6), ...arm("r", -16, 26, 104), ...leg("l", -10, 0, 16), ...leg("r", 6, 16, 16), ...head(0, 30) }),
  p("dodge", "회피", "액션", { ...torso(-15, -18, -14), ...arm("l", -40, -34, 56), ...arm("r", -34, -50, 62), ...leg("l", -22, 34, 18), ...leg("r", 16, 52, 22), ...head(-12, -18, -10) }),
  p("wave", "손 흔들기", "제스처", { ...arm("r", 52, 12, 58), ...arm("l", -78, 0, 12), ...head(-6, 8, 6) }),
  p("cheer", "만세", "제스처", { ...arms(86, 6, 12), ...head(-15) }),
  p("think", "생각하기", "제스처", { ...arm("r", -14, 36, 118), ...arm("l", -58, 22, 76), ...head(12, -12, -8) }),
  p("point", "가리키기", "제스처", { ...arm("r", -8, 84, 8), ...arm("l", -76, 0, 16), finger2_r1: [0, 0, 74], finger2_r2: [0, 0, 66], ...head(0, -8) }),
  p("bow_greet", "인사", "제스처", { ...arms(-68, 20, 40), ...torso(20), chest: [20, 0, 0], ...head(16), ...legs(-6, 0, 4) }),
  p("clap", "박수", "제스처", { ...arms(-40, 46, 90), ...head(-6) }),
  p("salute", "경례", "제스처", { ...arm("r", 18, 40, 110), ...arm("l", -86, 0, 4), ...head(-6) }),
  p("shrug", "어깨 으쓱", "제스처", { ...arms(-56, 8, 82), wrist_l: [0, 0, -22], wrist_r: [0, 0, 22], ...head(8, 0, 8) }),
  p("stretch", "기지개", "일상", { ...torso(-15), ...arms(92, 10, 24), ...head(-15), ...legs(-8, 0, 6) }),
  p("selfie", "셀카", "일상", { ...arm("r", 26, 62, 52), ...arm("l", -58, 26, 60), ...head(-10, -10, -12) }),
  p("read", "독서", "일상", { ...torso(12), ...arms(-30, 58, 84), ...head(20) }),
  p("phone", "휴대폰 보기", "일상", { ...torso(10), ...arm("l", -34, 54, 96), ...arm("r", -50, 42, 74), ...head(20, -6) }),
  p("lean_side", "기대기", "일상", { ...arm("l", -88, -26, 22), ...arm("r", -70, 6, 26), ...leg("l", -4, 0, 10), ...leg("r", -8, 18, 4), ...head(0, 14, -10) }),
];

/** Complete pose replacement; never inherit stale rotations from the previous pose. */
export function ultimatePoseForPreset(preset: UltimateRigPreset): UltimateRigPose {
  const joints = Object.fromEntries(Object.entries(preset.joints).map(([joint, degrees]) => [
    joint,
    clampUltimateRotation(joint as UltimateJointId, degrees.map((value) => value * Math.PI / 180) as Rotation),
  ]));
  return { ...createUltimateRigPose(), joints };
}
