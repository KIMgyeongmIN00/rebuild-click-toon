"use client";

import { useT } from "@/lib/i18n/client";
import type { PoseState } from "@/types/pose";
import { ChoiceButton } from "@/components/ui/choice-button";

type Light = PoseState["light2d"];
/** Positions on the 2D light pad: x left..right, y bottom..top, relative to the frame. */
export const LIGHT_PRESETS: { id: string; label: string; light: Omit<Light, "color"> }[] = [
  { id: "soft", label: "기본", light: { x: -0.5, y: 0.6, intensity: 1.6 } },
  { id: "front", label: "정면광", light: { x: 0, y: 0.25, intensity: 1.8 } },
  { id: "side", label: "측광", light: { x: -1, y: 0.1, intensity: 2.4 } },
  { id: "top", label: "위에서", light: { x: 0, y: 1, intensity: 2 } },
];

export function LightPresets({ light, onChange, disabled }: { light: Light; onChange: (next: Light) => void; disabled?: boolean }) {
  const t = useT();
  return (
    <div className="grid grid-cols-4 gap-1">
      {LIGHT_PRESETS.map((preset) => {
        const active = preset.light.x === light.x && preset.light.y === light.y && preset.light.intensity === light.intensity;
        return (
          <ChoiceButton look="cell" selected={active} key={preset.id} type="button" disabled={disabled} aria-pressed={active} onClick={() => onChange({ ...light, ...preset.light })}
            className="px-1">{t(preset.label)}</ChoiceButton>
        );
      })}
    </div>
  );
}
