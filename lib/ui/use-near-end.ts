"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Calls `onNear` when the returned sentinel element comes within `margin` of the viewport,
 * or is already above it (the reader dragged the scrollbar past it).
 * Pass `enabled=false` while a page is loading or when there is nothing more to load, so the
 * observer is only live when a request is allowed. If the sentinel is still visible after a
 * page lands (a tall screen), `enabled` flipping back to true re-observes and fires again.
 */
export function useNearEnd<T extends Element>(onNear: () => void, enabled: boolean, margin = "600px") {
  // State, not a ref object: the sentinel can move to another element while `enabled` stays true.
  const [node, setNode] = useState<T | null>(null);
  const callback = useRef(onNear);
  useEffect(() => { callback.current = onNear; });
  useEffect(() => {
    if (!enabled || !node || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) callback.current();
    }, { rootMargin: `1000000px 0px ${margin} 0px` });
    observer.observe(node);
    return () => observer.disconnect();
  }, [enabled, margin, node]);
  return setNode;
}
