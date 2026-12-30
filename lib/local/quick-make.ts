"use client";
// "이대로 만들기" on a public work hands the choice to the workshop, which draws the scene and asks for
// the picture. The address alone never spends a generation: this note must have been left by the button
// in the same tab, it works once and for five minutes.

const KEY = "clicktoon:quick-make";
const TTL_MS = 5 * 60 * 1000;

/** `characterIds`: one per figure. `instruction`: use the work's public extra instruction too. */
export type QuickMake = { characterIds: string[]; instruction: boolean };

export function leaveQuickMake(choice: QuickMake): boolean {
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify({ ...choice, at: Date.now() }));
    return true;
  } catch { return false; }
}

export function takeQuickMake(): QuickMake | null {
  try {
    const raw = window.sessionStorage.getItem(KEY);
    window.sessionStorage.removeItem(KEY);
    const note = raw ? JSON.parse(raw) as Partial<QuickMake> & { at?: number } : null;
    if (!note || typeof note.at !== "number" || Math.abs(Date.now() - note.at) > TTL_MS) return null;
    if (!Array.isArray(note.characterIds) || !note.characterIds.length || !note.characterIds.every((id) => typeof id === "string")) return null;
    return { characterIds: note.characterIds, instruction: note.instruction === true };
  } catch { return null; }
}
