"use client";

import { memo, useMemo } from "react";
import { poseSilhouette, silhouetteViewBox, type SilhouetteFigure } from "@/lib/pose/pose-silhouette";

/** Stick-figure icon of one or two rig poses; figure 2 is drawn in teal. */
export const PoseSilhouette = memo(function PoseSilhouette({ figures, className }: { figures: SilhouetteFigure[]; className?: string }) {
  const { silhouettes, viewBox } = useMemo(() => {
    const silhouettes = poseSilhouette(figures);
    return { silhouettes, viewBox: silhouetteViewBox(silhouettes) };
  }, [figures]);
  return (
    <svg viewBox={viewBox} className={className} aria-hidden="true">
      {silhouettes.map((figure, index) => (
        <g key={index} stroke={index === 0 ? "currentColor" : "var(--figure-2)"} fill={index === 0 ? "currentColor" : "var(--figure-2)"} strokeWidth={0.035} strokeLinecap="round">
          {figure.lines.map(([x1, y1, x2, y2], line) => <line key={line} x1={x1} y1={y1} x2={x2} y2={y2} />)}
          <circle cx={figure.head.x} cy={figure.head.y} r={figure.head.r} stroke="none" />
        </g>
      ))}
    </svg>
  );
});
