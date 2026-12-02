import { z } from "zod";
import { FIGURE_SPACING, type Figure } from "../../types/pose";
import { createUltimateRigPose, parseUltimateRigPose, type UltimateRigPose } from "./ultimate-rig";
import { referenceCameraSchema, type ReferenceCamera } from "./reference-camera";
import { referencePlacementSchema, type ReferencePlacement } from "./reference-placement";
import { referenceFigureHeight } from "./reference-preview";

/** One person found in a photo by /api/reference-pose. */
export type PhotoPerson = {
  /** Only the joints the solve wrote; merge onto a rest pose. */
  pose: UltimateRigPose;
  placement: ReferencePlacement;
  /**
   * Body center as a fraction of image width, and full standing height as a
   * fraction of image height. headTop, head, pelvis and feet are where the
   * top of the head, the head center, the pelvis and the point midway between
   * the ankles are in the image ([x, y], 0..1 from the top-left; outside 0..1
   * when cropped out), used to place the workroom camera. Answers from before
   * they existed lack them.
   */
  screen: { centerX: number; heightRatio: number; headTop?: [number, number]; head?: [number, number]; pelvis?: [number, number]; feet?: [number, number] };
  /** Pelvis yaw relative to the person the camera azimuth is measured from. */
  facingDegrees: number;
  /** Distance behind that person along the camera's line of sight, in figure heights. */
  depth: number;
};
export type PhotoAnalysis = { camera: ReferenceCamera; people: PhotoPerson[] };

/** An image point as [x, y] fractions; a cropped-out part may lie off the image. */
const anchor = z.tuple([z.number().finite().min(-4).max(8), z.number().finite().min(-4).max(8)]);
const personSchema = z.object({
  pose: z.unknown(),
  placement: referencePlacementSchema,
  screen: z.object({ centerX: z.number().finite().min(0).max(1), heightRatio: z.number().finite().positive(), headTop: anchor.optional(), head: anchor.optional(), pelvis: anchor.optional(), feet: anchor.optional() }).strict(),
  facingDegrees: z.number().finite().min(-180).max(180),
  // Answers from before depth existed read as side by side.
  depth: z.number().finite().min(-2).max(2).default(0),
}).strict();

/** Validates the API answer. Throws on anything unexpected. */
export function parsePhotoAnalysis(data: unknown): PhotoAnalysis {
  const parsed = z.object({ camera: referenceCameraSchema, people: z.array(personSchema).min(1).max(2) }).strict().parse(data);
  return { camera: parsed.camera, people: parsed.people.map((person) => ({ ...person, pose: parseUltimateRigPose(person.pose) })) };
}

/** Closest and farthest two figures may stand apart, in scene units (a figure is 1.7 tall). */
const MIN_GAP = FIGURE_SPACING;
const MAX_GAP = 4;
/** Front-to-back distance that already keeps two bodies from occupying the same space. */
const MIN_DEPTH_GAP = 0.35;
const FIGURE_HEIGHT = 1.7;

export type PhotoSceneChoice = { include: boolean; characterId: string | null };

/**
 * Builds the scene's figures from the photo. The workroom camera is not
 * moved, so the photo's camera angle is turned into the figures' own yaw:
 * people are laid out left to right along the default camera's screen axis
 * (+x), as they appear in the photo, and each is turned so the default
 * camera sees them from the photo's angle. Existing figure ids and scales
 * are reused in order, and every pose starts from the rest pose so no hand
 * or finger from the previous pose is left behind.
 */
export function buildPhotoFigures(analysis: PhotoAnalysis, choices: PhotoSceneChoice[], existing: Figure[], imageAspect: number, newId: () => string): Figure[] {
  const chosen = analysis.people.map((person, index) => ({ person, choice: choices[index] })).filter((item) => item.choice?.include);
  const people = chosen.map((item) => item.person);
  const mean = people.reduce((sum, person) => sum + person.screen.centerX, 0) / (people.length || 1);
  const meanHeight = people.reduce((sum, person) => sum + person.screen.heightRatio, 0) / (people.length || 1);
  // Scene units per image width, measured on the people themselves.
  const unitsPerWidth = (1.7 / Math.max(meanHeight, 0.05)) * (Number.isFinite(imageAspect) && imageAspect > 0 ? imageAspect : 1);
  let offsets = people.map((person) => (person.screen.centerX - mean) * unitsPerWidth);
  // Toward the camera is +z; depth is measured away from it.
  const meanDepth = people.reduce((sum, person) => sum + person.depth, 0) / (people.length || 1);
  const depths = people.map((person) => -(person.depth - meanDepth) * FIGURE_HEIGHT);
  if (offsets.length === 2) {
    const gap = offsets[1] - offsets[0];
    // One person behind the other may overlap sideways; only people at the
    // same distance need the minimum side-by-side gap.
    const apart = Math.abs(depths[1] - depths[0]) >= MIN_DEPTH_GAP;
    const clamped = Math.min(MAX_GAP, apart ? Math.max(0, gap) : Math.max(MIN_GAP, gap));
    offsets = [-clamped / 2, clamped / 2];
  }
  // A camera standing toward the subject's own left (+azimuth) equals the
  // subject turned the other way in front of a fixed camera.
  const yaw = (degrees: number) => {
    const wrapped = ((((degrees + 180) % 360) + 360) % 360) - 180;
    return wrapped * Math.PI / 180;
  };
  return chosen.map(({ person, choice }, index) => {
    const previous = existing[index];
    const scale = previous?.scale ?? 1;
    const base = { id: previous?.id ?? newId(), characterId: choice.characterId, bones: {}, rotationY: yaw(person.facingDegrees - analysis.camera.azimuthDegrees), scale };
    const rest = createUltimateRigPose();
    const pose: UltimateRigPose = { ...rest, joints: { ...rest.joints, ...person.pose.joints } };
    const ground: Figure = { ...base, ultimateRigPose: pose, position: [offsets[index], 0, Math.round(depths[index] * 1000) / 1000] };
    return { ...ground, position: [ground.position[0], referenceFigureHeight(ground, person.placement), ground.position[2]] };
  });
}
