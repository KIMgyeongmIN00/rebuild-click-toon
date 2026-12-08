import { REFERENCE_POSE_EXAMPLES } from "./reference-pose-examples";
import { ULTIMATE_RIG_PRESETS, ultimatePoseForPreset } from "./ultimate-rig-presets";
import { describeUltimatePose, type SemanticPose } from "./ultimate-rig-semantic-pose";

/**
 * Reviewed photo-pose examples (seeds) for example retrieval (lib/rag/pose-example-search.ts).
 * Each has a stable key, an English meaning and its pose in the estimate's own format (figure-frame
 * limb directions [left, up, forward] from the subject's point of view, semantic degrees).
 *
 * - `preset:<id>`: the workshop preset of that id (lib/pose/ultimate-rig-presets.ts).
 * - `authored:<id>`: written directly in the data map's format; the four that replace a preset for
 *   the model come from reference-pose-examples.ts, the rest target poses that photos often get
 *   wrong (floor sitting, deep bends, kneeling back on the heels, twists, one-leg balance).
 *
 * `checks` are what the meaning claims, stated on joint positions. scripts/test-pose-example-seeds.cjs
 * solves every seed onto the rig, runs forward kinematics with the GLB's own bone offsets and
 * asserts each claim, plus that the deterministic stance word is the expected one. Positions are in
 * GLB units (a figure is about 9 tall); `left of` means toward the subject's own left (+X).
 *
 * Two presets are left out because forward kinematics contradicts their names: `hands_behind`
 * (뒷짐) puts the wrists beside and in front of the hips, not behind the back, and `hands_hips`
 * (허리에 손) holds the hands in front of the lower chest, not on the hips. Both bend the elbow
 * forward from a hanging upper arm, so the forearm cannot reach back. `bow_shoot` and `guard` are
 * kept with meanings rewritten to what the joints actually show.
 *
 * The rig cannot lie down or go on all fours: the pelvis pitch is limited to 35 degrees
 * (ultimate-rig-limits.ts), so there are no lying or crawling seeds. Back views and hidden limbs are
 * camera and visibility matters, not poses: the same seed serves a photo taken from behind.
 */
export type SeedPoint =
  | "head" | "chest" | "pelvis"
  | `${"shoulder" | "elbow" | "wrist" | "hip" | "knee" | "ankle" | "toes"}_${"l" | "r"}`;
export type SeedCheck = [SeedPoint, "above" | "below" | "ahead of" | "behind" | "left of" | "right of", SeedPoint, number?];
export type PoseExampleSeed = {
  key: string;
  meaning: string;
  /** The stance word lib/rag/pose-example-summary.ts must derive from the pose. */
  stance: string;
  checks: SeedCheck[];
  pose: Required<SemanticPose>;
};

type PresetSeed = { id: string; meaning: string; stance: string; checks: SeedCheck[] };
const PRESET_SEEDS: PresetSeed[] = [
  { id: "base", meaning: "standing relaxed with both arms hanging at the sides", stance: "upright legs", checks: [["wrist_l", "below", "shoulder_l", 2], ["wrist_r", "below", "shoulder_r", 2]] },
  { id: "attention", meaning: "standing at attention, arms straight down along the body", stance: "upright legs", checks: [["wrist_l", "below", "pelvis"], ["wrist_r", "below", "pelvis"]] },
  { id: "relaxed", meaning: "standing loosely with soft elbows and the head turned a little", stance: "upright legs", checks: [["wrist_l", "below", "shoulder_l", 1.5], ["wrist_r", "below", "shoulder_r", 1.5]] },
  { id: "contrapposto", meaning: "standing with the weight on the right leg and the left knee relaxed", stance: "upright legs", checks: [["ankle_l", "above", "ankle_r"]] },
  { id: "arms_crossed", meaning: "standing with the arms folded across the chest", stance: "upright legs", checks: [["wrist_l", "right of", "elbow_l"], ["wrist_r", "left of", "elbow_r"], ["wrist_l", "ahead of", "chest"], ["wrist_r", "ahead of", "chest"]] },
  { id: "open_arms", meaning: "arms spread wide open at shoulder height", stance: "upright legs", checks: [["wrist_l", "left of", "shoulder_l", 1.5], ["wrist_r", "right of", "shoulder_r", 1.5], ["wrist_l", "above", "chest"]] },
  { id: "lean_back", meaning: "standing and leaning back with the head tipped up", stance: "upright legs", checks: [["head", "behind", "pelvis"]] },
  { id: "sit", meaning: "seated on a chair: thighs level and forward, knees bent near a right angle, shins down", stance: "thighs forward, knees bent", checks: [["knee_l", "ahead of", "hip_l", 1], ["knee_r", "ahead of", "hip_r", 1], ["ankle_l", "below", "knee_l", 1]] },
  { id: "sit_relaxed", meaning: "sitting reclined against a backrest with the legs forward", stance: "thighs forward, knees bent", checks: [["head", "behind", "pelvis"], ["knee_l", "ahead of", "hip_l", 1]] },
  { id: "sit_floor", meaning: "sitting on the floor with the knees out and the shins folded in front", stance: "thighs forward, knees folded", checks: [["knee_l", "left of", "hip_l"], ["knee_r", "right of", "hip_r"], ["ankle_l", "right of", "knee_l"]] },
  { id: "kneel", meaning: "kneeling upright on both knees with the shins flat behind", stance: "kneeling", checks: [["ankle_l", "behind", "knee_l", 1], ["ankle_r", "behind", "knee_r", 1], ["knee_l", "below", "pelvis", 1]] },
  { id: "kneel_one", meaning: "kneeling on the right knee with the left foot planted forward", stance: "kneeling on one knee", checks: [["ankle_r", "behind", "knee_r", 1], ["knee_l", "ahead of", "hip_l", 1], ["knee_r", "below", "knee_l"]] },
  { id: "walk", meaning: "walking: the left leg steps forward, the right leg trails behind", stance: "stride", checks: [["ankle_l", "ahead of", "ankle_r", 0.5], ["wrist_r", "ahead of", "wrist_l"]] },
  { id: "sprint", meaning: "sprinting with a high left knee drive and the body leaning forward", stance: "stride", checks: [["knee_l", "ahead of", "knee_r", 1], ["head", "ahead of", "pelvis"]] },
  { id: "jump", meaning: "jumping with both arms thrown overhead and the knees bent", stance: "other", checks: [["wrist_l", "above", "head", 1], ["wrist_r", "above", "head", 1]] },
  { id: "land", meaning: "landing low with the knees deeply bent, torso forward, one arm out for balance", stance: "thighs forward, knees bent", checks: [["head", "ahead of", "pelvis"], ["knee_l", "ahead of", "hip_l", 1]] },
  { id: "climb", meaning: "climbing: the left arm reaches high overhead and the left knee is lifted", stance: "one thigh raised", checks: [["wrist_l", "above", "head", 1], ["knee_l", "above", "knee_r", 1]] },
  { id: "action", meaning: "action pose: left arm raised and bent, right leg stepping forward", stance: "stride", checks: [["elbow_l", "above", "shoulder_l"], ["knee_r", "ahead of", "knee_l"]] },
  { id: "dynamic", meaning: "dynamic pose leaning back: left arm up, left knee forward, right leg reaching back", stance: "stride", checks: [["elbow_l", "above", "shoulder_l"], ["ankle_r", "behind", "pelvis"]] },
  { id: "kick", meaning: "high front kick with the right leg straight out at hip height", stance: "one thigh raised", checks: [["ankle_r", "ahead of", "pelvis", 2], ["ankle_r", "above", "knee_l", 1]] },
  { id: "guard", meaning: "fighting stance with both fists raised in front of the chest and the knees bent", stance: "stride", checks: [["wrist_l", "ahead of", "chest", 1], ["wrist_r", "ahead of", "chest", 1], ["wrist_l", "above", "pelvis", 1]] },
  { id: "sword", meaning: "both hands raised overhead for a downward sword strike, left foot forward", stance: "stride", checks: [["wrist_l", "above", "head"], ["wrist_r", "above", "head"], ["ankle_l", "ahead of", "ankle_r"]] },
  { id: "bow_shoot", meaning: "aiming forward: the left arm straight out in front, the right elbow bent out to the side with the hand in front of the chest", stance: "upright legs", checks: [["wrist_l", "ahead of", "shoulder_l", 1.5], ["elbow_r", "right of", "shoulder_r", 0.5], ["wrist_r", "ahead of", "chest", 1]] },
  { id: "dodge", meaning: "dodging backward, leaning away with the head turned", stance: "stride", checks: [["head", "behind", "pelvis"]] },
  { id: "wave", meaning: "waving with the right hand raised beside the head", stance: "upright legs", checks: [["wrist_r", "above", "shoulder_r"], ["wrist_l", "below", "shoulder_l", 1.5]] },
  { id: "cheer", meaning: "both arms stretched straight up, close enough to touch the ears", stance: "upright legs", checks: [["wrist_l", "above", "head", 1.5], ["wrist_r", "above", "head", 1.5]] },
  { id: "point", meaning: "pointing forward with the right arm straight out", stance: "upright legs", checks: [["wrist_r", "ahead of", "shoulder_r", 1.5], ["wrist_l", "below", "shoulder_l", 1.5]] },
  { id: "bow_greet", meaning: "bowing politely from the waist with the head down", stance: "upright legs", checks: [["head", "ahead of", "pelvis", 0.8]] },
  { id: "clap", meaning: "clapping with both hands together in front of the chest", stance: "upright legs", checks: [["wrist_l", "ahead of", "chest", 0.5], ["wrist_r", "ahead of", "chest", 0.5], ["wrist_l", "right of", "elbow_l"]] },
  { id: "salute", meaning: "saluting with the right hand at the brow", stance: "upright legs", checks: [["wrist_r", "above", "shoulder_r"], ["wrist_l", "below", "shoulder_l", 1.5]] },
  { id: "shrug", meaning: "shrugging with the elbows bent and the hands open at the sides", stance: "upright legs", checks: [["wrist_l", "ahead of", "elbow_l"], ["wrist_r", "ahead of", "elbow_r"]] },
  { id: "stretch", meaning: "stretching both arms overhead with the back arched", stance: "upright legs", checks: [["wrist_l", "above", "head", 1.5], ["head", "behind", "pelvis"]] },
  { id: "selfie", meaning: "taking a selfie with the right arm raised forward", stance: "upright legs", checks: [["wrist_r", "ahead of", "chest", 1], ["wrist_r", "above", "shoulder_r"]] },
  { id: "read", meaning: "reading a book held in both hands with the head bowed", stance: "upright legs", checks: [["wrist_l", "ahead of", "chest", 0.5], ["wrist_l", "below", "head"]] },
  { id: "phone", meaning: "looking down at a phone held in front of the chest", stance: "upright legs", checks: [["wrist_l", "ahead of", "chest", 0.5]] },
  { id: "lean_side", meaning: "standing relaxed with a slight lean and the head tilted", stance: "upright legs", checks: [["wrist_l", "below", "shoulder_l", 1.5]] },
];

type AuthoredSeed = { id: string; meaning: string; stance: string; checks: SeedCheck[]; pose?: Required<SemanticPose> };
/** The four hand-posed examples already sent to the model replace their presets here too. */
const FIXED_AUTHORED: AuthoredSeed[] = [
  { id: "squat", meaning: "crouching low with both feet flat on the ground", stance: "thighs forward, knees folded", checks: [["knee_l", "ahead of", "hip_l", 1], ["knee_l", "above", "ankle_l", 1]] },
  { id: "run", meaning: "running stride: left thigh forward, right leg pushing off behind, arms swinging", stance: "stride", checks: [["knee_l", "ahead of", "knee_r", 1], ["ankle_r", "behind", "pelvis"]] },
  { id: "think", meaning: "thinking while holding the head with the right hand", stance: "upright legs", checks: [["wrist_r", "above", "elbow_r", 1]] },
  { id: "punch", meaning: "throwing a right straight punch with the left fist guarding", stance: "stride", checks: [["wrist_r", "ahead of", "shoulder_r", 1.5], ["wrist_r", "ahead of", "wrist_l", 1]] },
];

const NEW_AUTHORED: (AuthoredSeed & { pose: Required<SemanticPose> })[] = [
  {
    id: "sit_legs_out",
    meaning: "sitting on the floor with both legs stretched straight forward, leaning back on the hands",
    stance: "thighs forward, legs straight",
    checks: [["ankle_l", "ahead of", "knee_l", 1], ["wrist_l", "behind", "pelvis"], ["wrist_r", "behind", "pelvis"]],
    pose: {
      limbs: {
        shoulder_l: [0.25, -0.8, -0.5], elbow_l: [0.2, -0.85, -0.45], hip_l: [0.12, -0.02, 1], knee_l: [0.1, -0.05, 1],
        shoulder_r: [-0.25, -0.8, -0.5], elbow_r: [-0.2, -0.85, -0.45], hip_r: [-0.12, -0.02, 1], knee_r: [-0.1, -0.05, 1],
      },
      angles: { torso: [-10, 0, 0], ankle_l: [20, 0, 0], ankle_r: [20, 0, 0] },
    },
  },
  {
    id: "hug_knees",
    meaning: "sitting on the floor hugging the knees to the chest, head lowered",
    stance: "thighs forward, knees folded",
    checks: [["knee_l", "above", "pelvis"], ["wrist_l", "ahead of", "pelvis", 1]],
    pose: {
      limbs: {
        shoulder_l: [0.2, -0.45, 0.87], elbow_l: [-0.85, -0.1, 0.5], hip_l: [0.15, 0.45, 0.88], knee_l: [0.05, -0.97, -0.2],
        shoulder_r: [-0.2, -0.45, 0.87], elbow_r: [0.85, -0.1, 0.5], hip_r: [-0.15, 0.45, 0.88], knee_r: [-0.05, -0.97, -0.2],
      },
      // The pelvis rolls back (the hip joint alone cannot lift a thigh this high) and the spine curls forward.
      angles: { root: [-25, 0, 0], torso: [45, 0, 0], head: [15, 0, 0] },
    },
  },
  {
    id: "hands_on_knees",
    meaning: "bent forward with the hands resting on slightly bent knees, catching breath",
    stance: "upright, knees bent",
    checks: [["head", "ahead of", "pelvis", 1], ["wrist_l", "ahead of", "hip_l"]],
    pose: {
      limbs: {
        shoulder_l: [0.15, -0.8, 0.58], elbow_l: [0.1, -0.95, 0.3], hip_l: [0.05, -0.95, 0.3], knee_l: [0.03, -0.96, -0.28],
        shoulder_r: [-0.15, -0.8, 0.58], elbow_r: [-0.1, -0.95, 0.3], hip_r: [-0.05, -0.95, 0.3], knee_r: [-0.03, -0.96, -0.28],
      },
      angles: { root: [20, 0, 0], torso: [25, 0, 0], head: [-15, 0, 0] },
    },
  },
  {
    id: "reach_down",
    meaning: "bending deep at the waist with both arms hanging down toward the floor",
    stance: "upright legs",
    checks: [["wrist_r", "below", "pelvis", 1], ["wrist_l", "below", "pelvis", 1], ["head", "ahead of", "pelvis", 1.5]],
    pose: {
      limbs: {
        shoulder_l: [0.15, -0.95, 0.2], elbow_l: [0.1, -0.9, 0.4], hip_l: [0.05, -1, 0], knee_l: [0.05, -1, -0.05],
        shoulder_r: [-0.05, -1, 0.05], elbow_r: [-0.05, -1, 0.1], hip_r: [-0.05, -1, 0], knee_r: [-0.05, -1, -0.05],
      },
      angles: { root: [30, 0, 0], torso: [60, 0, 0], head: [-10, 0, 0] },
    },
  },
  {
    id: "look_back",
    meaning: "standing with the upper body twisted, looking back over the right shoulder",
    stance: "upright legs",
    checks: [["shoulder_l", "ahead of", "shoulder_r", 0.3]],
    pose: {
      limbs: {
        shoulder_l: [0.2, -0.98, 0], elbow_l: [0.2, -0.96, 0.17], hip_l: [0, -1, 0], knee_l: [0, -1, -0.06],
        shoulder_r: [-0.2, -0.98, 0], elbow_r: [-0.2, -0.96, 0.17], hip_r: [0, -1, 0], knee_r: [0, -1, -0.06],
      },
      angles: { torso: [0, -40, 0], head: [0, -60, 0] },
    },
  },
  {
    id: "hands_behind_head",
    meaning: "standing with both hands behind the head and the elbows spread out",
    stance: "upright legs",
    checks: [["elbow_l", "above", "shoulder_l"], ["elbow_l", "left of", "shoulder_l"], ["wrist_l", "right of", "elbow_l", 0.5], ["wrist_r", "left of", "elbow_r", 0.5]],
    pose: {
      limbs: {
        shoulder_l: [0.75, 0.6, -0.1], elbow_l: [-0.7, 0.45, -0.3], hip_l: [0, -1, 0], knee_l: [0, -1, -0.06],
        shoulder_r: [-0.75, 0.6, -0.1], elbow_r: [0.7, 0.45, -0.3], hip_r: [0, -1, 0], knee_r: [0, -1, -0.06],
      },
      angles: { head: [5, 0, 0] },
    },
  },
  {
    id: "reach_up_tiptoe",
    meaning: "reaching straight up with the left arm while rising on tiptoe, right arm down",
    stance: "upright legs",
    checks: [["wrist_l", "above", "head", 2], ["wrist_r", "below", "shoulder_r", 1.5], ["ankle_l", "above", "toes_l", 0.7]],
    pose: {
      limbs: {
        shoulder_l: [0.1, 1, 0], elbow_l: [0.08, 1, 0.02], hip_l: [0, -1, 0], knee_l: [0, -1, -0.03],
        shoulder_r: [-0.2, -0.98, 0], elbow_r: [-0.2, -0.96, 0.17], hip_r: [0, -1, 0], knee_r: [0, -1, -0.03],
      },
      angles: { head: [-20, 0, 0], ankle_l: [35, 0, 0], ankle_r: [35, 0, 0] },
    },
  },
  {
    id: "tuck_jump",
    meaning: "jumping with both knees pulled up toward the chest and the arms forward",
    stance: "thighs forward, knees folded",
    checks: [["knee_l", "above", "pelvis"], ["knee_r", "above", "pelvis"], ["wrist_l", "ahead of", "chest", 1]],
    pose: {
      limbs: {
        shoulder_l: [0.2, -0.2, 0.96], elbow_l: [0.15, -0.1, 0.98], hip_l: [0.1, 0.45, 0.89], knee_l: [0, -0.9, -0.4],
        shoulder_r: [-0.2, -0.2, 0.96], elbow_r: [-0.15, -0.1, 0.98], hip_r: [-0.1, 0.45, 0.89], knee_r: [0, -0.9, -0.4],
      },
      angles: { root: [-25, 0, 0], torso: [35, 0, 0], ankle_l: [20, 0, 0], ankle_r: [20, 0, 0] },
    },
  },
  {
    id: "seiza",
    meaning: "kneeling and sitting back on the heels with the hands on the thighs",
    stance: "kneeling",
    checks: [["ankle_l", "behind", "knee_l", 1], ["ankle_r", "behind", "knee_r", 1], ["knee_l", "ahead of", "pelvis", 1]],
    pose: {
      limbs: {
        shoulder_l: [0.15, -0.9, 0.4], elbow_l: [0.05, -0.3, 0.95], hip_l: [0.08, -0.3, 0.95], knee_l: [0, -0.45, -0.89],
        shoulder_r: [-0.15, -0.9, 0.4], elbow_r: [-0.05, -0.3, 0.95], hip_r: [-0.08, -0.3, 0.95], knee_r: [0, -0.45, -0.89],
      },
      angles: { ankle_l: [40, 0, 0], ankle_r: [40, 0, 0] },
    },
  },
  {
    id: "side_lunge",
    meaning: "side lunge: the weight on the bent left leg out to the side, the right leg straight out to the other side",
    stance: "legs wide apart",
    checks: [["ankle_l", "left of", "hip_l", 0.5], ["ankle_r", "right of", "hip_r", 0.5], ["knee_l", "below", "pelvis"]],
    pose: {
      limbs: {
        shoulder_l: [0.3, -0.9, 0.3], elbow_l: [0.2, -0.8, 0.55], hip_l: [0.6, -0.72, 0.35], knee_l: [0.15, -0.95, -0.2],
        shoulder_r: [-0.3, -0.9, 0.3], elbow_r: [-0.2, -0.8, 0.55], hip_r: [-0.62, -0.78, 0], knee_r: [-0.62, -0.78, 0],
      },
      angles: { root: [10, 0, 0], torso: [15, 0, 0] },
    },
  },
  {
    id: "one_leg_balance",
    meaning: "balancing on the left leg with the right knee lifted high and the arms out to the sides",
    stance: "one thigh raised",
    checks: [["knee_r", "above", "knee_l", 1], ["wrist_l", "left of", "shoulder_l", 1.5], ["wrist_r", "right of", "shoulder_r", 1.5]],
    pose: {
      limbs: {
        shoulder_l: [1, 0.05, 0], elbow_l: [1, 0.05, 0.05], hip_l: [0, -1, 0], knee_l: [0, -1, -0.06],
        shoulder_r: [-1, 0.05, 0], elbow_r: [-1, 0.05, 0.05], hip_r: [-0.05, 0.15, 0.99], knee_r: [0, -1, 0.05],
      },
      angles: { ankle_r: [30, 0, 0] },
    },
  },
  {
    id: "chin_on_hand",
    meaning: "sitting forward with the right elbow on the knee and the chin resting on the right hand",
    stance: "thighs forward, knees bent",
    checks: [["wrist_r", "above", "elbow_r", 1], ["wrist_r", "ahead of", "chest"], ["knee_r", "ahead of", "hip_r", 1]],
    pose: {
      limbs: {
        shoulder_l: [0.2, -0.75, 0.6], elbow_l: [-0.2, -0.3, 0.93], hip_l: [0.1, 0, 1], knee_l: [0, -1, -0.05],
        shoulder_r: [-0.1, -0.75, 0.65], elbow_r: [0.1, 0.85, 0.5], hip_r: [-0.1, 0, 1], knee_r: [0, -1, -0.05],
      },
      angles: { torso: [30, 0, 0], head: [-15, 0, 0] },
    },
  },
];

const presetPose = (id: string): Required<SemanticPose> => {
  const preset = ULTIMATE_RIG_PRESETS.find((item) => item.id === id);
  if (!preset) throw new Error(`Missing seed preset ${id}`);
  return describeUltimatePose(ultimatePoseForPreset(preset));
};
const fixedPose = (id: string): Required<SemanticPose> => {
  const example = REFERENCE_POSE_EXAMPLES.find((item) => item.id === id);
  if (!example) throw new Error(`Missing fixed example ${id}`);
  return example.pose;
};

export const POSE_EXAMPLE_SEEDS: PoseExampleSeed[] = [
  ...PRESET_SEEDS.map(({ id, ...seed }) => ({ key: `preset:${id}`, ...seed, pose: presetPose(id) })),
  ...FIXED_AUTHORED.map(({ id, ...seed }) => ({ key: `authored:${id}`, ...seed, pose: fixedPose(id) })),
  ...NEW_AUTHORED.map(({ id, ...seed }) => ({ key: `authored:${id}`, ...seed })),
];

const SEED_MEANINGS = new Map(POSE_EXAMPLE_SEEDS.map((seed) => [seed.key, seed.meaning]));
/** The meaning comes from this file, never from a DB row: only reviewed text reaches the prompt. */
export const seedMeaning = (key: string | null | undefined) => (key ? SEED_MEANINGS.get(key) ?? null : null);
