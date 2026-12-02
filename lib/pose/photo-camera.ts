import type { Figure } from "../../types/pose";
import type { ReferenceCamera } from "./reference-camera";
import type { PhotoPerson } from "./photo-scene";
import { poseAnchors, poseTopHeight, type PoseAnchorName } from "./pose-silhouette";

/** Same shape as the workroom's saved camera (components/pose-editor/scene.tsx CameraState). */
export type PhotoCameraState = { position: [number, number, number]; target: [number, number, number]; fov: number };

/** A figure built from a photo and where that person was in the photo. */
export type PhotoSubject = { figure: Figure; screen: PhotoPerson["screen"] };

/**
 * The view the camera is placed for. fov is the canvas camera's vertical
 * field of view in degrees (kept unless the photo's lens was estimated).
 * frameAspect is width / height of the output frame, drawn as the largest box
 * of that shape centered in the canvas; viewAspect is the canvas's own
 * width / height; imageAspect is the photo's.
 */
export type PhotoView = { fov: number; frameAspect: number; viewAspect: number; imageAspect: number };

/** Vertical field of view, in degrees, for each estimated lens. */
export const LENS_FOV = { wide: 70, normal: 45, telephoto: 28 } as const;

type Vec = [number, number, number];
const round = (value: number) => Math.round(value * 1000) / 1000;
const positive = (value: number, fallback: number) => Number.isFinite(value) && value > 0 ? value : fallback;
const add = (a: Vec, b: Vec, scale = 1): Vec => [a[0] + b[0] * scale, a[1] + b[1] * scale, a[2] + b[2] * scale];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** A figure is 1.7 scene units tall at scale 1. */
const FIGURE_HEIGHT = 1.7;
/** Closest the camera may come to the nearest anchor, in scene units. */
const MIN_CLEARANCE = 0.25;
const ANCHORS: PoseAnchorName[] = ["headTop", "head", "pelvis", "feet"];
/** A point the photo crops out is only the model's guess, so it counts less than a seen one. */
const OFF_FRAME_WEIGHT = 0.2;

/**
 * Where to put the orbit camera so the figures built from a photo
 * (buildPhotoFigures) sit in the output frame the way the people sat in the
 * photo: the photo's height angle and lens, and each person's head top, head,
 * pelvis and feet at the same place in the frame, which sets how close the camera is, how
 * big the people are, where they sit and what the frame crops. The photo's
 * left-right angle is already in the figures' yaw, so the camera stays in
 * front (+z). The frame matches the photo's height; a photo wider than the
 * frame is cropped at the sides, slid to keep the people in. Answers without
 * screen anchors fall back to framing presets.
 */
export function photoCameraState(estimate: ReferenceCamera, subjects: PhotoSubject[], view: PhotoView): PhotoCameraState | null {
  if (!subjects.length || !(view.fov > 0)) return null;
  const fov = estimate.lens ? LENS_FOV[estimate.lens] : view.fov;
  const frameAspect = positive(view.frameAspect, 1);
  // A canvas narrower than the frame shows the frame shorter than the canvas.
  const frameScale = Math.min(1, positive(view.viewAspect, frameAspect) / frameAspect);
  /** Half the frame's height at distance 1. */
  const k = Math.tan((fov * Math.PI / 180) / 2) * frameScale;
  const elevation = estimate.elevationDegrees * Math.PI / 180;
  const back: Vec = [0, Math.sin(elevation), Math.cos(elevation)];
  const up: Vec = [0, Math.cos(elevation), -Math.sin(elevation)];
  const right: Vec = [1, 0, 0];
  const solved = anchoredCamera(subjects, { back, up, right, k, frameAspect, imageAspect: positive(view.imageAspect, frameAspect) });
  if (solved) {
    return {
      position: add(solved.target, back, solved.distance).map(round) as Vec,
      target: solved.target.map(round) as Vec,
      fov,
    };
  }
  return presetCamera(estimate, subjects.map((subject) => subject.figure), { back, k, frameAspect, fov });
}

type Basis = { back: Vec; up: Vec; right: Vec; k: number; frameAspect: number; imageAspect: number };

/**
 * Solves the camera's sideways and vertical offset and its distance so the
 * figures' anchors project to where the photo has them, by weighted least
 * squares (each point gives two equations linear in the three unknowns).
 * When the points are too close on screen to tell distance apart, the
 * distance comes from the people's estimated standing height instead.
 */
function anchoredCamera(subjects: PhotoSubject[], { back, up, right, k, frameAspect, imageAspect }: Basis): { target: Vec; distance: number } | null {
  const points: { world: Vec; image: [number, number]; weight: number }[] = [];
  for (const { figure, screen } of subjects) {
    if (!figure.ultimateRigPose) continue;
    const local = poseAnchors(figure.ultimateRigPose);
    const place = ([x, y, z]: Vec): Vec => {
      const cos = Math.cos(figure.rotationY), sin = Math.sin(figure.rotationY);
      // Same yaw as three.js rotation.y, then scale and position.
      return [figure.position[0] + (x * cos + z * sin) * figure.scale, figure.position[1] + y * figure.scale, figure.position[2] + (-x * sin + z * cos) * figure.scale];
    };
    for (const name of ANCHORS) {
      const image = screen[name];
      if (!image) continue;
      const inside = image.every((value) => value >= -0.02 && value <= 1.02);
      points.push({ world: place(local[name]), image, weight: inside ? 1 : OFF_FRAME_WEIGHT });
    }
  }
  if (!points.length) return null;

  // Arms and legs reach past the head and pelvis: keep about a third of a standing height free on each side.
  const reach = Math.max(...subjects.map((subject) => subject.screen.heightRatio)) * 0.35 / imageAspect;
  const toFrameX = frameXMapping(points.filter((point) => point.weight === 1).map((point) => point.image[0]), imageAspect, frameAspect, reach);
  const totalWeight = points.reduce((sum, point) => sum + point.weight, 0);
  const origin = points.reduce<Vec>((sum, point) => add(sum, point.world, point.weight / totalWeight), [0, 0, 0]);
  const kx = k * frameAspect;
  // Per point: offsets from the origin along the camera axes, and frame NDC (-1..1, y up).
  const rows = points.map(({ world, image, weight }) => {
    const offset = add(world, origin, -1);
    return { c: dot(offset, right), a: dot(offset, up), b: dot(offset, back), X: 2 * toFrameX(image[0]) - 1, Y: 1 - 2 * image[1], w: weight };
  });
  const nearest = Math.max(...rows.map((row) => row.b));
  const inFront = (distance: number) => Number.isFinite(distance) && distance > nearest + MIN_CLEARANCE;
  const result = (s: number, t: number, distance: number) => ({ target: add(add(origin, right, s), up, t), distance });

  // Distance from the people's standing height: H tall spans 2 * heightRatio of the frame's NDC height.
  const heightRatio = subjects.reduce((sum, subject) => sum + subject.screen.heightRatio, 0) / subjects.length;
  const scale = subjects.reduce((sum, subject) => sum + subject.figure.scale, 0) / subjects.length;
  const byHeight = FIGURE_HEIGHT * scale / (2 * k * Math.max(heightRatio, 0.05));

  // The mannequin's proportions are not a person's (its head is bigger), so
  // cropped-out guesses can contradict the visible points; when no camera in
  // front of the people fits all of them, only the points in the frame count.
  const solved = solveRows(rows, byHeight) ?? solveRows(rows.filter((row) => row.w === 1), byHeight);
  if (solved) return result(...solved);
  const seen = rows.some((row) => row.w === 1) ? rows.filter((row) => row.w === 1) : rows;
  if (!inFront(byHeight)) return null;
  const s = seen.reduce((sum, { c, b, X }) => sum + c - X * kx * (byHeight - b), 0) / seen.length;
  const t = seen.reduce((sum, { a, b, Y }) => sum + a - Y * k * (byHeight - b), 0) / seen.length;
  return result(s, t, byHeight);

  /** The anchored camera from some of the points, or null when they cannot place it. */
  function solveRows(subset: typeof rows, guess: number): Vec | null {
    const spread = Math.max(0, ...subset.flatMap((p) => subset.map((q) => Math.hypot((p.X - q.X) * frameAspect, p.Y - q.Y))));
    if (subset.length < 2 || spread < 0.1) return null;
    // Unknowns [s, t, d]: s + X·kx·d = c + X·kx·b and t + Y·k·d = a + Y·k·b.
    // Each equation's error is the on-screen error times the point's depth
    // (k·(d − b)), so the solve is repeated with weights 1 / depth², which
    // makes it measure distance on screen; otherwise far-off guessed points
    // with large coordinates pull the camera off the visible ones.
    let solution: Vec | null = null;
    let distance = Math.max(guess, nearest + MIN_CLEARANCE * 2);
    for (let round = 0; round < 8; round++) {
      const equations = subset.flatMap(({ c, a, b, X, Y, w }) => {
        const depth = k * Math.max(distance - b, MIN_CLEARANCE);
        const weight = w / (depth * depth);
        return [
          { row: [1, 0, X * kx] as Vec, value: c + X * kx * b, weight },
          { row: [0, 1, Y * k] as Vec, value: a + Y * k * b, weight },
        ];
      });
      solution = leastSquares(equations);
      if (!solution || !inFront(solution[2])) return null;
      distance = solution[2];
    }
    // A distance far from what the people's size suggests is noise in the anchors.
    return solution && solution[2] > guess / 3 && solution[2] < guess * 3 ? solution : null;
  }
}

/**
 * Image x (0..1) to output-frame x (0..1) when the frame shows the photo's
 * full height. A frame wider than the photo shows it whole; a narrower one
 * crops the sides, centered unless that would cut the people off; `reach`
 * is how far, in photo widths, a body may extend past its anchors.
 */
function frameXMapping(xs: number[], imageAspect: number, frameAspect: number, reach: number): (x: number) => number {
  /** Frame width in photo widths. */
  const visible = frameAspect / imageAspect;
  if (visible >= 1) return (x) => 0.5 + (x - 0.5) / visible;
  const margin = Math.max(visible * 0.08, reach);
  const low = Math.min(...xs) - margin, high = Math.max(...xs) + margin;
  const left = high - low > visible ? (low + high - visible) / 2 : Math.min(Math.max(0.5 - visible / 2, high - visible), low);
  return (x) => (x - left) / visible;
}

/** Solves a 3-unknown weighted linear least squares problem; null when degenerate. */
function leastSquares(equations: { row: Vec; value: number; weight: number }[]): Vec | null {
  const m = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  const v = [0, 0, 0];
  for (const { row, value, weight } of equations) {
    for (let i = 0; i < 3; i++) {
      v[i] += weight * row[i] * value;
      for (let j = 0; j < 3; j++) m[i][j] += weight * row[i] * row[j];
    }
  }
  const det = (a: number[][]) => a[0][0] * (a[1][1] * a[2][2] - a[1][2] * a[2][1]) - a[0][1] * (a[1][0] * a[2][2] - a[1][2] * a[2][0]) + a[0][2] * (a[1][0] * a[2][1] - a[1][1] * a[2][0]);
  const d = det(m);
  if (!Number.isFinite(d) || Math.abs(d) < 1e-9) return null;
  // Cramer's rule.
  return [0, 1, 2].map((column) => det(m.map((row, i) => row.map((value, j) => j === column ? v[i] : value))) / d) as Vec;
}

/**
 * Answers without screen anchors: frames the figures by the estimated
 * framing (full body, upper body, portrait), centered on the poses' real
 * height so a crouched figure is not pushed to the bottom.
 */
function presetCamera(estimate: ReferenceCamera, figures: Figure[], { back, k, frameAspect, fov }: { back: Vec; k: number; frameAspect: number; fov: number }): PhotoCameraState {
  const xs = figures.map((figure) => figure.position[0]);
  const spread = Math.max(...xs) - Math.min(...xs);
  const tops = figures.map((figure) => figure.position[1] + (figure.ultimateRigPose ? poseTopHeight(figure.ultimateRigPose) : FIGURE_HEIGHT) * figure.scale);
  const bottom = Math.min(...figures.map((figure) => figure.position[1]));
  const height = Math.max(0.3, Math.max(...tops) - bottom);
  const standing = FIGURE_HEIGHT * Math.max(...figures.map((figure) => figure.scale));
  // Cropped framings look at the upper body of a standing height.
  const center = estimate.framing === "portrait" ? bottom + standing * 0.86 : estimate.framing === "upper_body" ? bottom + standing * 0.7 : bottom + height / 2;
  const frameHeight = estimate.framing === "portrait" ? standing * 0.32 : estimate.framing === "upper_body" ? standing * 0.65 : height * 1.2;
  const width = (estimate.framing === "full_body" ? Math.max(height, standing * 0.6) : standing * 0.8) + spread;
  const distance = Math.max(frameHeight, width / frameAspect) / (2 * k) * 1.15;
  const target: Vec = [
    xs.reduce((sum, x) => sum + x, 0) / figures.length,
    center,
    figures.reduce((sum, figure) => sum + figure.position[2], 0) / figures.length,
  ];
  return { position: add(target, back, distance).map(round) as Vec, target: target.map(round) as Vec, fov };
}
