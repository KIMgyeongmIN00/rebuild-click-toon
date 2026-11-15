// The reference-pose route no longer sends example images; its examples are text
// (lib/pose/reference-pose-examples.ts, REFERENCE_CAMERA_GUIDE). Only this note remains.
// Verified against the GLB's upper-arm -> lower-arm rest offsets and XYZ rotation.
// This is a local-frame calibration, not a rule for a rotated parent or mixed-axis pose.
export const SHOULDER_AXIS_GUIDANCE = "Shoulder Z calibration in the identity parent frame, with X=Y=0: the subject's left upper arm points +X and its right upper arm points -X in the rest T-pose. Raising them toward +Y uses shoulder_l Z positive and shoulder_r Z negative (approximately +1.57 and -1.57 radians for vertical); lowering them uses shoulder_l Z negative and shoulder_r Z positive. At Z=0 both extend sideways. These signs are not a general screen-space rule: account for parent rotation, other Euler axes, camera and occlusion; do not force a sign if uncertain.";
