import { ULTIMATE_RIG_PRESETS, ultimatePoseForPreset } from "./ultimate-rig-presets";
import { describeUltimatePose, type SemanticPose } from "./ultimate-rig-semantic-pose";

/**
 * Text-only pose examples sent to the model with the rig data map, in the
 * data map's own format. An entry without `pose` is derived from the editor
 * preset of the same id; an entry with `pose` was hand-posed in the pose
 * inspector and replaces that preset's shape for the model only.
 */
type Example = { id: string; meaning?: string; pose?: Required<SemanticPose> };

const EXAMPLES: Example[] = [
  { id: "base" },
  { id: "cheer", meaning: "both arms stretched straight up, close enough to touch the ears" },
  { id: "sit", meaning: "seated as if on a chair: thighs just above horizontal and slightly apart, knees bent about 100 degrees, forearms resting forward" },
  {
    id: "squat",
    meaning: "crouching low with both feet flat on the ground",
    pose: {
      limbs: {
        shoulder_l: [0.51, -0.83, 0.24], elbow_l: [-0.33, -0.4, 0.85], hip_l: [0.34, 0.3, 0.89], knee_l: [-0.29, -0.76, -0.59],
        shoulder_r: [-0.51, -0.83, 0.24], elbow_r: [0.33, -0.4, 0.85], hip_r: [-0.34, 0.3, 0.89], knee_r: [0.29, -0.76, -0.59],
      },
      angles: { root: [-9, 0, 0], torso: [16, 0, 0], head: [10, 0, 0], ankle_l: [-35, 0, 0], ankle_r: [-35, 0, 0] },
    },
  },
  {
    id: "run",
    pose: {
      limbs: {
        shoulder_l: [0.4, 0.02, -0.92], elbow_l: [0.72, -0.68, 0.14], hip_l: [0.07, -0.56, 0.83], knee_l: [0.01, -0.92, -0.39],
        shoulder_r: [-0.37, -0.82, 0.44], elbow_r: [0.62, 0.05, 0.78], hip_r: [-0.07, -0.82, -0.57], knee_r: [-0.05, -0.1, -0.99],
      },
      angles: { torso: [16, -8, 0], head: [-10, 0, 0], ankle_l: [12, 0, 0], ankle_r: [-22, 0, 0] },
    },
  },
  {
    id: "think",
    meaning: "thinking while holding the head with the right hand",
    pose: {
      limbs: {
        shoulder_l: [0.49, -0.85, 0.2], elbow_l: [-0.24, -0.21, 0.95], hip_l: [0, -1, 0], knee_l: [0, -1, -0.06],
        shoulder_r: [-0.78, 0.03, 0.62], elbow_r: [0.57, 0.75, -0.33], hip_r: [0, -1, 0], knee_r: [0, -1, -0.06],
      },
      angles: { head: [12, -12, 8] },
    },
  },
  {
    id: "punch",
    meaning: "throwing a punch with the right hand clenched into a fist",
    pose: {
      limbs: {
        shoulder_l: [0.74, -0.41, -0.53], elbow_l: [-0.28, -0.36, 0.89], hip_l: [0.14, -0.94, -0.31], knee_l: [0.13, -0.72, -0.68],
        shoulder_r: [-0.36, -0.24, 0.9], elbow_r: [-0.26, -0.24, 0.93], hip_r: [-0.17, -0.9, 0.4], knee_r: [-0.13, -0.93, -0.33],
      },
      angles: {
        torso: [0, -20, 0], head: [0, -10, 0], thumb_r: [25, -10, 2],
        finger1_r: [0, 0, 100], finger2_r: [0, 0, 100], finger3_r: [0, 0, 100], finger4_r: [0, 0, 100],
      },
    },
  },
  { id: "kneel_one", meaning: "kneeling with the right knee resting on the ground" },
];

export const REFERENCE_POSE_EXAMPLES: { id: string; meaning: string | null; pose: Required<SemanticPose> }[] = EXAMPLES.map(({ id, meaning, pose }) => {
  if (pose) return { id, meaning: meaning ?? null, pose };
  const preset = ULTIMATE_RIG_PRESETS.find((item) => item.id === id);
  if (!preset) throw new Error(`Missing reference preset ${id}`);
  return { id, meaning: meaning ?? null, pose: describeUltimatePose(ultimatePoseForPreset(preset)) };
});

export function referencePoseExamplesText(): string {
  return [
    "REFERENCE POSES in this output format (unlisted angle controls are 0):",
    ...REFERENCE_POSE_EXAMPLES.map(({ id, meaning, pose }) => `- ${id}${meaning ? ` (${meaning})` : ""}: ${JSON.stringify(pose)}`),
  ].join("\n");
}
