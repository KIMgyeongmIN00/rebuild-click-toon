"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createHistory, record, redo as redoStep, undo as undoStep, type UndoHistory } from "./undo-history";

/** Edits closer together than this are one undo step. */
const SETTLE_MS = 400;

/**
 * Tracks `value` and offers undo/redo. Changes are recorded once they settle;
 * undoing during a burst first records the burst, then steps back over it.
 * `rebase` makes a state the starting point without an undo step, for loads
 * that the user did not make (restoring a saved scene).
 */
export function useUndoHistory<T>(value: T, setValue: (next: T) => void) {
  const history = useRef<UndoHistory<T>>(createHistory(value));
  const latest = useRef(value);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [flags, setFlags] = useState({ canUndo: false, canRedo: false });
  // Button state, refreshed whenever the history or the tracked value moves.
  const changed = useCallback(() => {
    const { past, present, future } = history.current;
    const settled = latest.current === present;
    setFlags((current) => {
      const next = { canUndo: past.length > 0 || !settled, canRedo: future.length > 0 && settled };
      return next.canUndo === current.canUndo && next.canRedo === current.canRedo ? current : next;
    });
  }, []);

  const flush = useCallback(() => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    const next = record(history.current, latest.current);
    if (next !== history.current) { history.current = next; changed(); }
  }, [changed]);

  useEffect(() => {
    latest.current = value;
    if (value === history.current.present) {
      if (timer.current) { clearTimeout(timer.current); timer.current = null; }
      changed();
      return;
    }
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flush, SETTLE_MS);
    changed();
  }, [value, flush, changed]);

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const step = useCallback((direction: "undo" | "redo") => {
    flush();
    const next = direction === "undo" ? undoStep(history.current) : redoStep(history.current);
    if (next === history.current) return false;
    history.current = next;
    latest.current = next.present;
    setValue(next.present);
    changed();
    return true;
  }, [flush, setValue, changed]);

  const rebase = useCallback((state: T) => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    history.current = createHistory(state);
    latest.current = state;
    changed();
  }, [changed]);

  return {
    undo: useCallback(() => step("undo"), [step]),
    redo: useCallback(() => step("redo"), [step]),
    rebase,
    ...flags,
  };
}
