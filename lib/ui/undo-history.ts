/**
 * Undo history over immutable snapshots, compared by reference. The editor
 * records a snapshot when a burst of edits settles or a held gesture ends, so one drag or slider
 * gesture is one step.
 */
export const UNDO_LIMIT = 80;

export type UndoHistory<T> = { past: T[]; present: T; future: T[] };

export const createHistory = <T>(present: T): UndoHistory<T> => ({ past: [], present, future: [] });

/** A new state ends any redo branch; the oldest step drops past the limit. */
export function record<T>(history: UndoHistory<T>, next: T, limit = UNDO_LIMIT): UndoHistory<T> {
  if (next === history.present) return history;
  return { past: [...history.past, history.present].slice(-limit), present: next, future: [] };
}

export function undo<T>(history: UndoHistory<T>): UndoHistory<T> {
  if (!history.past.length) return history;
  return { past: history.past.slice(0, -1), present: history.past[history.past.length - 1], future: [history.present, ...history.future] };
}

export function redo<T>(history: UndoHistory<T>): UndoHistory<T> {
  if (!history.future.length) return history;
  return { past: [...history.past, history.present], present: history.future[0], future: history.future.slice(1) };
}
