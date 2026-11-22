/**
 * Colors that tell figures apart, by their order in the scene: on the canvas,
 * in the photo review and in the pose render sent to the model, where the
 * prompt names each mannequin by its color.
 */
export const FIGURE_COLORS = [
  { hex: "#4c7df0", name: "BLUE" },
  { hex: "#16a394", name: "TEAL (green-blue)" },
] as const;

export const figureColor = (index: number) => FIGURE_COLORS[index] ?? null;
