"use client";

import { useT } from "@/lib/i18n/client";
import { useMemo, useState, type ReactNode } from "react";
import { Camera, Search, Star, User, X } from "lucide-react";
import { ULTIMATE_PRESET_GROUPS, ULTIMATE_RIG_PRESETS, ultimatePoseForPreset } from "@/lib/pose/ultimate-rig-presets";
import type { UltimateRigPose } from "@/lib/pose/ultimate-rig";
import { SCOPE_LABELS, type SavedScene } from "@/lib/pose/saved-scenes";
import type { SilhouetteFigure } from "@/lib/pose/pose-silhouette";
import { ULTIMATE_DUO_PRESETS } from "../ultimate-duo-presets";
import { PoseSilhouette } from "./pose-silhouette";
import { Button } from "@/components/ui/button";
import { ChoiceButton } from "@/components/ui/choice-button";
import { EmptyState } from "@/components/ui/empty-state";

const MINE = "★내 자세", ALL = "전체", DUO = "2인";
const CHIPS = [ALL, MINE, ...ULTIMATE_PRESET_GROUPS, DUO];

type Card = { key: string; label: string; group: string; hint?: string; figures: SilhouetteFigure[] | null; thumb?: string | null; tags: string[]; apply: () => void; remove?: () => void };

// Built once: preset poses never change.
const SINGLE = ULTIMATE_RIG_PRESETS.map((preset) => ({ preset, pose: ultimatePoseForPreset(preset) }));
const DUOS = ULTIMATE_DUO_PRESETS.map((preset) => ({ preset, figures: [preset.left, preset.right] as SilhouetteFigure[] }));

function savedFigures(entry: SavedScene): SilhouetteFigure[] | null {
  if (entry.scope === "figure") return [{ pose: entry.pose }];
  if (entry.scope === "camera") return null;
  return entry.figures.flatMap((figure) => figure.ultimateRigPose ? [{ pose: figure.ultimateRigPose, position: figure.position, rotationY: figure.rotationY }] : []);
}

/**
 * 자세 tab: search, category chips and a 3-column card grid. Single poses
 * apply to the selected figure, 2-person poses to the first two figures, and
 * saved poses (★내 자세) by their saved scope.
 */
export function PoseTab({ canApplySingle, initialQuery = "", onApplySingle, onApplyDuo, onApplySaved, saved, onRemoveSaved, legacy }: {
  /** False when the selected figure uses the legacy model. */
  canApplySingle: boolean;
  initialQuery?: string;
  onApplySingle: (pose: UltimateRigPose, presetId: string) => void;
  onApplyDuo: (id: string) => void;
  onApplySaved: (entry: SavedScene) => void;
  /** ★내 자세: the account's saves when signed in, this browser's otherwise. */
  saved: SavedScene[];
  onRemoveSaved: (id: string) => void;
  /** Shown instead of the grid for a legacy-model figure. */
  legacy?: ReactNode;
}) {
  const t = useT();
  const [query, setQuery] = useState(initialQuery);
  const [chip, setChip] = useState(ALL);

  const cards = useMemo<Card[]>(() => [
    ...saved.map((entry) => ({ key: `saved-${entry.id}`, label: entry.name, group: MINE, hint: SCOPE_LABELS[entry.scope], figures: savedFigures(entry), thumb: entry.thumbUrl, tags: entry.tags, apply: () => onApplySaved(entry), remove: () => onRemoveSaved(entry.id) })),
    ...SINGLE.map(({ preset, pose }) => ({ key: preset.id, label: preset.label, group: preset.group, figures: [{ pose }], tags: [], apply: () => onApplySingle(pose, preset.id) })),
    ...DUOS.map(({ preset, figures }) => ({ key: `duo-${preset.id}`, label: preset.label, group: DUO, hint: preset.hint, figures, tags: [preset.group], apply: () => onApplyDuo(preset.id) })),
  ], [saved, onApplySingle, onApplyDuo, onApplySaved, onRemoveSaved]);

  const needle = query.trim().toLowerCase();
  const visible = cards.filter((card) => (chip === ALL || card.group === chip)
    && (!needle || [card.label, card.group, card.hint ?? "", ...card.tags].some((text) => text.toLowerCase().includes(needle))));

  return (
    <div className="@container space-y-3">
      <label className="flex items-center gap-2 rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm focus-within:border-[var(--accent)]">
        <Search size={15} className="text-[var(--muted)]" aria-hidden="true" />
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("자세 검색 (예: 앉기, 펀치)")} aria-label={t("자세 검색")} className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-[var(--muted)]" />
        {query && <Button variant="ghost" size="iconSm" type="button" onClick={() => setQuery("")} aria-label={t("검색어 지우기")} className="text-[var(--muted)]"><X size={14} /></Button>}
      </label>
      <div className="flex flex-wrap gap-2" role="tablist" aria-label={t("자세 분류")}>
        {CHIPS.map((item) => (
          <ChoiceButton look="chip" selected={chip === item} key={item} type="button" role="tab" aria-selected={chip === item} onClick={() => setChip(item)}
            >
            {t(item)}
          </ChoiceButton>
        ))}
      </div>
      {legacy && chip !== MINE && chip !== DUO ? legacy : (
        <>
          {!canApplySingle && chip !== DUO && chip !== MINE && <p className="text-xs text-[var(--muted)]">{t("자세를 적용할 인물을 선택해 주세요.")}</p>}
          {visible.length === 0 ? (
            <EmptyState className="p-4">
              {chip === MINE && !needle ? t("저장한 자세가 없어요. 아래의 자세 저장(Ctrl+S)으로 지금 장면을 저장해 보세요.") : t("찾는 자세가 없어요.")}
            </EmptyState>
          ) : (
            <ul className="grid grid-cols-3 gap-2 @md:grid-cols-4">
              {visible.map((card) => (
                <li key={card.key} className="group relative">
                  <Button variant="plain" type="button" onClick={card.apply} title={card.hint ? `${t(card.label)} · ${t(card.hint)}` : t(card.label)}
                    disabled={card.group !== DUO && card.group !== MINE && !canApplySingle}
                    className="flex w-full flex-col items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 text-[var(--foreground)] transition hover:z-10 hover:border-[var(--accent)] hover:shadow-md disabled:opacity-40">
                    <span className="relative flex aspect-square w-full items-center justify-center overflow-visible rounded-lg bg-[var(--surface-2)] text-[var(--foreground)]">
                      {card.thumb
                        // eslint-disable-next-line @next/next/no-img-element -- signed thumbnail URL
                        ? <img src={card.thumb} alt="" className="absolute inset-0 h-full w-full rounded-lg object-cover" />
                        : card.figures?.length
                        ? <PoseSilhouette figures={card.figures} className="h-full w-full transition-transform duration-150 group-hover:scale-110" />
                        : card.hint === "카메라 각도" ? <Camera size={22} className="text-[var(--muted)]" aria-hidden="true" /> : <User size={22} className="text-[var(--muted)]" aria-hidden="true" />}
                    </span>
                    <span className="w-full truncate text-center text-[11px]">{card.group === MINE && <Star size={10} className=" inline text-[var(--accent)]" aria-hidden="true" />}{t(card.label)}</span>
                  </Button>
                  {card.remove && (
                    <Button variant="float" size="iconSm" type="button" onClick={card.remove} aria-label={t("{0} 삭제", t(card.label))} className="absolute right-1 top-1 hidden hover:text-[var(--danger)] group-hover:inline-flex group-focus-within:inline-flex"><X size={12} /></Button>
                  )}
                </li>
              ))}
            </ul>
          )}
          <p className="text-[10px] leading-relaxed text-[var(--muted)]">{t("1인 자세는 선택한 인물에, 2인 자세는 앞의 두 인물에 적용돼요. 손 접촉과 소품은 직접 조정해 주세요.")}</p>
        </>
      )}
    </div>
  );
}
