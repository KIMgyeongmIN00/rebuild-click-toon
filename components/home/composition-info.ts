import { ULTIMATE_DUO_PRESETS } from "@/components/pose-editor/ultimate-duo-presets";
import { ULTIMATE_RIG_PRESETS, ultimatePoseForPreset } from "@/lib/pose/ultimate-rig-presets";
import type { SilhouetteFigure } from "@/lib/pose/pose-silhouette";
import { compositionHref } from "@/lib/pose/home-compositions";

export type CompositionInfo = { key: string; label: string; group: string; href: string; figures: SilhouetteFigure[]; hint?: string };

const cache = new Map<string, CompositionInfo | null>();

/** A default composition (preset:<id> or duo:<id>) with its label, workroom link and 3D figures. */
export function compositionInfo(key: string): CompositionInfo | null {
  if (cache.has(key)) return cache.get(key)!;
  const [kind, id] = key.split(":");
  let info: CompositionInfo | null = null;
  if (kind === "preset") {
    const preset = ULTIMATE_RIG_PRESETS.find((item) => item.id === id);
    if (preset) info = { key, label: preset.label, group: preset.group, href: compositionHref({ preset: id }), figures: [{ pose: ultimatePoseForPreset(preset) }] };
  } else if (kind === "duo") {
    const preset = ULTIMATE_DUO_PRESETS.find((item) => item.id === id);
    if (preset) info = { key, label: preset.label, group: "2인", href: compositionHref({ duo: id }), figures: [preset.left, preset.right], hint: `${preset.group} ${preset.hint}` };
  }
  cache.set(key, info);
  return info;
}
