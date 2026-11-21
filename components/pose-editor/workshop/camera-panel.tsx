"use client";

import { Save } from "lucide-react";
import type { ReferenceCamera } from "@/lib/pose/reference-camera";

/** Preset viewpoints, in the same azimuth/elevation terms as the photo camera. */
export const CAMERA_VIEWS: { id: string; label: string; camera: Omit<ReferenceCamera, "confidence"> }[] = [
  { id: "front", label: "정면", camera: { framing: "full_body", azimuthDegrees: 0, elevationDegrees: 5 } },
  { id: "three_quarter", label: "3/4 측면", camera: { framing: "full_body", azimuthDegrees: -35, elevationDegrees: 8 } },
  { id: "side", label: "측면", camera: { framing: "full_body", azimuthDegrees: -90, elevationDegrees: 0 } },
  { id: "high", label: "부감", camera: { framing: "full_body", azimuthDegrees: -20, elevationDegrees: 40 } },
  { id: "low", label: "앙각", camera: { framing: "full_body", azimuthDegrees: -15, elevationDegrees: -25 } },
];

/** Full-frame focal lengths as vertical field of view (24 mm sensor height). */
export const LENSES = [24, 35, 85].map((mm) => ({ mm, fov: 2 * Math.atan(12 / mm) * 180 / Math.PI }));

export function CameraPanel({ onView, onLens, onSaveCamera }: { onView: (camera: ReferenceCamera) => void; onLens: (fov: number) => void; onSaveCamera: () => void }) {
  return (
    <div className="space-y-3">
      <div>
        <div className="mb-1.5 text-xs font-medium text-[var(--muted)]">시점</div>
        <div className="grid grid-cols-5 gap-1">
          {CAMERA_VIEWS.map((view) => (
            <button key={view.id} type="button" onClick={() => onView({ ...view.camera, confidence: 1 })}
              className="rounded-lg bg-[var(--surface-2)] px-1 py-2 text-[11px] transition hover:bg-[var(--accent)]/15">{view.label}</button>
          ))}
        </div>
      </div>
      <div>
        <div className="mb-1.5 text-xs font-medium text-[var(--muted)]">렌즈</div>
        <div className="grid grid-cols-3 gap-1">
          {LENSES.map((lens) => (
            <button key={lens.mm} type="button" onClick={() => onLens(lens.fov)} title={lens.mm === 24 ? "넓게, 원근감 강하게" : lens.mm === 85 ? "좁게, 원근감 약하게" : "자연스러운 시야"}
              className="rounded-lg bg-[var(--surface-2)] px-1 py-2 text-xs tabular-nums transition hover:bg-[var(--accent)]/15">{lens.mm}mm</button>
          ))}
        </div>
      </div>
      <button type="button" onClick={onSaveCamera} className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--border)] px-3 py-2 text-xs transition hover:border-[var(--accent)] hover:text-[var(--accent)]">
        <Save size={13} aria-hidden="true" /> 카메라만 저장
      </button>
    </div>
  );
}
