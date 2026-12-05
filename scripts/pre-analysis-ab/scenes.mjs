// Workshop scenes of the pre-analysis A/B experiment (QA-02 follow-up).
// Each case is a full PoseState as the workshop stores it (localStorage
// "clicktoon:pose:ultimate:last:v2"); capture.cjs loads it in the real workshop
// and records the exact request the app would send.
// Usage: const cases = await loadCases(repo)
import { createRequire } from "node:module";
import path from "node:path";

const DEG = Math.PI / 180;

export async function loadCases(repo) {
  const { createJiti } = createRequire(path.join(repo, "package.json"))("jiti");
  const jiti = createJiti(path.join(repo, "x.js"), { alias: { "@": repo } });
  const P = await jiti.import("@/types/pose");
  const { ULTIMATE_RIG_PRESETS, ultimatePoseForPreset } = await jiti.import("@/lib/pose/ultimate-rig-presets");
  const { createUltimateRigPose } = await jiti.import("@/lib/pose/ultimate-rig");
  const { figureGeometry, cameraAngle } = await jiti.import("@/lib/generation/scene-facing");

  const preset = (id, extra = {}) => {
    const base = ultimatePoseForPreset(ULTIMATE_RIG_PRESETS.find((p) => p.id === id));
    return { ...base, joints: { ...base.joints, ...extra } };
  };
  // A rig pose from degrees (no clamping needed: every value is inside the joint limits).
  const deg = (joints) => Object.fromEntries(Object.entries(joints).map(([k, v]) => [k, v.map((x) => x * DEG)]));
  const figure = (id, rig, over = {}) => ({
    id, characterId: "kyle", bones: {}, ultimateRigPose: rig ?? createUltimateRigPose(),
    position: [0, 0, 0], rotationY: 0, scale: 1, ...over,
  });
  const scene = (figures, over = {}) => P.parsePoseState({
    ...P.DEFAULT_POSE,
    figures,
    style: "color_cel",
    renderMode: "color",
    background: "white",
    distortion: { type: "none", strength: 0.5 },
    // Closer than the default camera so a standing figure fills most of the frame.
    camera: { position: [0, 1.0, 2.7], target: [0, 0.88, 0], fov: 50 },
    ...over,
  });

  const cases = [
    {
      id: "front_full", label: "1인 정면 전신",
      expect: { figures: [{ body: "front", head: "front" }], shot: "full_body" },
      pose: scene([figure("f1", preset("relaxed"))]),
    },
    {
      id: "side_profile", label: "1인 측면(걷기)",
      expect: { figures: [{ body: "profile", head: "profile" }], shot: "full_body" },
      pose: scene([figure("f1", preset("walk"), { rotationY: 90 * DEG })]),
    },
    {
      id: "back_full", label: "1인 뒷모습 전신",
      expect: { figures: [{ body: "back", head: "back" }], shot: "full_body" },
      pose: scene([figure("f1", preset("base"), { rotationY: 180 * DEG })]),
    },
    {
      id: "over_shoulder", label: "1인 뒤돌아 어깨너머 보기(몸 뒤·머리 옆)",
      expect: { figures: [{ body: "back", head: "profile" }], shot: "full_body" },
      pose: scene([figure("f1", preset("relaxed", deg({ neck: [0, 30, 0], neck1: [0, 30, 0], head: [0, 30, 0] })), { rotationY: 180 * DEG })]),
    },
    {
      id: "high_3q", label: "1인 3/4 하이앵글",
      expect: { figures: [{ body: "front_3q", head: "front_3q" }], shot: "full_body" },
      pose: scene([figure("f1", preset("contrapposto"), { rotationY: -40 * DEG })], {
        camera: { position: [0.9, 3.0, 2.3], target: [0, 0.85, 0], fov: 50 },
      }),
    },
    {
      id: "half_crop", label: "1인 반신 크롭(손 흔들기)",
      expect: { figures: [{ body: "front", head: "front" }], shot: "waist_up" },
      pose: scene([figure("f1", preset("wave"))], {
        aspect: "9:16",
        camera: { position: [0, 1.4, 1.7], target: [0, 1.25, 0], fov: 50 },
      }),
    },
    {
      id: "duo_front_back", label: "2인(왼쪽 정면 손 흔들기, 오른쪽 뒷모습)",
      expect: { figures: [{ body: "front", head: "front" }, { body: "back", head: "back" }], shot: "full_body" },
      pose: scene([
        figure("f1", preset("wave"), { position: [-0.6, 0, 0] }),
        figure("f2", preset("relaxed"), { position: [0.6, 0, 0], rotationY: 180 * DEG }),
      ], { aspect: "4:3", camera: { position: [0, 1.0, 3.6], target: [0, 0.88, 0], fov: 50 } }),
    },
  ];
  // The facing the server will compute from each scene (checked against expect in capture.cjs).
  for (const c of cases) {
    c.computed = {
      figures: c.pose.figures.map((f) => {
        const g = figureGeometry(f, c.pose.camera);
        return { body: g.body.facing, bodyYaw: g.body.yawDegrees, head: g.head.facing, headYaw: g.head.yawDegrees };
      }),
      camera: cameraAngle(c.pose.camera),
    };
  }
  return cases;
}

/** True when a facing label belongs to the expected family (front, front_3q, profile, back_3q, back). */
export function facingMatches(expected, label) {
  if (!label) return false;
  if (expected === "front") return label === "front";
  if (expected === "back") return label === "back";
  return label.startsWith(`${expected}_`);
}
