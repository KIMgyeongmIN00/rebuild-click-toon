import { z } from "zod";

// Image-only camera inference is approximate, never a measured 3D reconstruction.
export const referenceCameraSchema = z.object({
  framing: z.enum(["full_body", "upper_body", "portrait"]),
  azimuthDegrees: z.number().finite().min(-180).max(180),
  elevationDegrees: z.number().finite().min(-80).max(80),
  confidence: z.number().finite().min(0).max(1),
  // Perspective strength. Answers from before it existed keep the workroom's own lens.
  lens: z.enum(["wide", "normal", "telephoto"]).optional(),
}).strict();
export type ReferenceCamera = z.infer<typeof referenceCameraSchema>;

/**
 * Model-facing description of the camera values, in words instead of example
 * images. The screen-direction statements follow the workroom's camera
 * placement (azimuth 90 puts the camera on the subject's own left).
 */
export const REFERENCE_CAMERA_GUIDE = `CAMERA GUIDE. Report the camera separately from the pose. The camera never changes the figure frame: a tilted or raised camera is not evidence that the body leans, and foreshortening caused by the camera must not be turned into limb directions.
- framing: portrait when the head and shoulders fill the frame; upper_body when the figure is shown from about the waist up; full_body when most of the body including the legs is in frame, even if hands or feet are cropped.
- azimuthDegrees is where the camera stands around the subject, measured from the subject's own front, -180..180.
  0: front view. The face and chest are square to the viewer and both shoulders look equally wide.
  Positive: the camera has moved toward the subject's own left side. The subject's chest and nose point toward screen left and the subject's left side is the nearer one. Around 30-60 is a three-quarter view with the far shoulder looking narrower; 90 is a pure left profile facing screen left, where one arm and leg hide the other.
  Negative: the mirror case, toward the subject's own right side. The chest and nose point toward screen right; -90 is a pure right profile facing screen right.
  180 or -180: back view. The back of the head, the back and the heels face the viewer.
- elevationDegrees is the camera's height angle, -80..80.
  0: eye-level. The ground is seen almost edge-on and the head and feet are drawn at a similar scale.
  Positive: high angle, looking down. The top of the head and the tops of the shoulders are visible, the head looks larger than the feet, the body shortens toward the feet and the ground fills the background around the legs. About 20-30 is mild, 45 is strong, 70 or more is nearly top-down.
  Negative: low angle, looking up. The underside of the chin or jaw shows, the feet and legs look larger than the head and sky or ceiling is behind the figure. About -20 to -30 is common; stronger is rare.
- Worked descriptions:
  An upright figure with the face square to the viewer, arms equally long on both sides and the ground barely visible: full_body, azimuth 0, elevation 0.
  A figure in pure profile facing screen left, the near arm hiding the far one: full_body, azimuth 90, elevation 0.
  The back of the head and the heels toward the viewer: full_body, azimuth 180, elevation 0.
  The viewer looks down onto the head and shoulders, floor visible all around the feet, the subject's front turned toward screen right: full_body, azimuth -40, elevation 45.
  The viewer is near the ground looking up, feet large in the frame, the subject's front turned toward screen left: full_body, azimuth 35, elevation -30.
  Cropped at the waist, face square to the viewer, seen from slightly above: upper_body, azimuth 0, elevation 10.
- lens is the perspective strength. wide: a close camera with strong perspective, near parts (a hand reaching out, the feet in a low shot) look much bigger than far ones and straight lines bend toward the edges. telephoto: a far camera with flat perspective, near and far parts of the body keep nearly the same size. normal: anything in between, most photos and drawings.
- Worked descriptions of placement in the frame: a head-to-toe figure filling the frame with almost no space above the head has its head near the top edge and its feet near the bottom edge; a close-up of the face and shoulders has the head large in the frame and the pelvis far below the bottom edge. Report these through each person's screen anchors, not through the camera.
- camera.confidence is 0..1. Lower it when the background gives no ground or horizon cue, or when the figure is drawn in a stylized perspective.`;
