/** Width of the workshop's right panel (PC). Null: the width the layout gives it. */
export const PANEL_MIN = 280;
export const PANEL_MAX = 560;
export const PANEL_STEP = 16;
/** The canvas never gets narrower than this. */
export const CANVAS_MIN = 480;
const KEY = "clicktoon:workshop-panel-width";

/** `room`: what the panel and the canvas share, without the gap between them. */
export function clampPanelWidth(width: number, room = Infinity): number {
  return Math.round(Math.max(PANEL_MIN, Math.min(PANEL_MAX, room - CANVAS_MIN, width)));
}

export function readPanelWidth(): number | null {
  try {
    const saved = Number(localStorage.getItem(KEY) ?? NaN);
    return Number.isFinite(saved) && saved > 0 ? clampPanelWidth(saved) : null;
  } catch { return null; }
}

export function savePanelWidth(width: number | null) {
  try {
    if (width === null) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, String(width));
  } catch { /* storage is off: the width lasts as long as the page */ }
}
