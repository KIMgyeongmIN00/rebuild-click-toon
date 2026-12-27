/**
 * Colors for WebGL materials, which cannot read CSS variables. The first group repeats a token in
 * app/globals.css, and scripts/test-design-system.cjs keeps the pairs equal.
 * Lights, the floor and exported pictures keep their own values: they are part of the render.
 */
export const CANVAS_SURROUND = "#eeeaf0"; // --canvas-surround
export const FIGURE_MOVING = "#9348ff"; // --figure-moving

/** Rig points and the line to an IK target. */
export const RIG_POINT = "#705c9b";
export const RIG_TARGET_MISSED = "#d86c59";
