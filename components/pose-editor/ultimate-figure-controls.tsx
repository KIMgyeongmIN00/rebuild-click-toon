"use client";

import { FIGURE_SCALE_MAX, FIGURE_SCALE_MIN, FIGURE_Y_MAX, FIGURE_Y_MIN, type Figure } from "@/types/pose";

/** Placement controls for the new rig; direct joint editing stays enabled. */
export function UltimateFigureControls({ figure, onTransform, onScaleChange, onReset }: {
  figure: Figure;
  onTransform: (patch: { position?: [number, number, number]; rotationY?: number }) => void;
  onScaleChange: (scale: number) => void;
  onReset: () => void;
}) {
  const positionControl = (axis: 0 | 1 | 2, label: string, min: number, max: number) => {
    const value = figure.position[axis];
    return <label className="block"><span className="flex justify-between"><span>{label}</span><span className="tabular-nums text-[var(--muted)]">{(Math.abs(value) < 0.005 ? 0 : value).toFixed(2)}</span></span>
      <input aria-label={label} className="mt-2 block w-full accent-[var(--accent)]" type="range" min={Math.min(min, value)} max={Math.max(max, value)} step="0.05" value={value} onChange={(event) => {
        const position: [number, number, number] = [...figure.position];
        position[axis] = Number(event.target.value);
        onTransform({ position });
      }} />
    </label>;
  };
  const degrees = Math.round(figure.rotationY * 180 / Math.PI);
  return <div className="space-y-3 text-xs">
    <label className="block"><span className="flex justify-between"><span>키 배율</span><span className="tabular-nums text-[var(--muted)]">{figure.scale.toFixed(2)}배</span></span>
      <input aria-label="키 배율" className="mt-2 block w-full accent-[var(--accent)]" type="range" min={FIGURE_SCALE_MIN} max={FIGURE_SCALE_MAX} step="0.01" value={figure.scale} onChange={(event) => onScaleChange(Number(event.target.value))} />
    </label>
    {positionControl(0, "좌우 위치", -3, 3)}
    {positionControl(2, "앞뒤 위치", -3, 3)}
    {positionControl(1, "높이", FIGURE_Y_MIN, FIGURE_Y_MAX)}
    <label className="block"><span className="flex justify-between"><span>방향</span><span className="tabular-nums text-[var(--muted)]">{degrees}°</span></span>
      <input aria-label="방향" className="mt-2 block w-full accent-[var(--accent)]" type="range" min={Math.min(-180, degrees)} max={Math.max(180, degrees)} step="1" value={degrees} onChange={(event) => onTransform({ rotationY: Number(event.target.value) * Math.PI / 180 })} />
    </label>
    <button type="button" className="rounded-lg bg-[var(--surface-2)] px-3 py-2 hover:bg-[var(--accent)]/15" onClick={onReset}>배치 초기화</button>
  </div>;
}
