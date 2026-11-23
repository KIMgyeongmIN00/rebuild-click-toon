"use client";
import { Plus, X } from "lucide-react";
import { CharacterWithUrls } from "@/types/character";
import { Figure, MAX_FIGURES } from "@/types/pose";
import { figureColor } from "@/lib/pose/figure-colors";

/**
 * 장면 속 인물: one card per figure (face, figure number, name; "?" when no
 * character) and a "+ 인물 추가" card. Pressing a card selects that figure;
 * characters are assigned from the "내 캐릭터" grid below, not from a menu.
 */
export function SceneFigures({
  figures,
  characters,
  selectedFigureId,
  onSelectFigure,
  onAddFigure,
  onRemoveFigure,
}: {
  figures: Figure[];
  characters: CharacterWithUrls[];
  selectedFigureId: string | null;
  onSelectFigure: (figureId: string) => void;
  onAddFigure: () => void;
  onRemoveFigure: (figureId: string) => void;
}) {
  const byId = new Map(characters.map((c) => [c.id, c]));
  const canAdd = figures.length < MAX_FIGURES;
  const canRemove = figures.length > 1;

  return (
    <div className="space-y-2">
      <div className="text-[10px] uppercase tracking-wide text-[var(--muted)]">장면 구성 · {figures.length}/{MAX_FIGURES}</div>
      <ul className="grid grid-cols-3 gap-2">
        {figures.map((figure, index) => {
          const character = figure.characterId ? byId.get(figure.characterId) : null;
          const active = figure.id === selectedFigureId;
          const color = figures.length > 1 ? figureColor(index)?.hex : undefined;
          return (
            <li key={figure.id} className="relative">
              <button type="button" aria-pressed={active} onClick={() => onSelectFigure(figure.id)}
                className={`flex w-full flex-col items-center gap-1 rounded-xl border p-2 text-center transition ${active ? "border-[var(--accent)] bg-[var(--accent)]/10" : "border-[var(--border)] hover:border-[var(--accent)]/60"}`}>
                <span className="flex aspect-square w-full items-center justify-center overflow-hidden rounded-lg bg-[var(--surface-2)]" style={color ? { boxShadow: `inset 0 -3px 0 ${color}` } : undefined}>
                  {character
                    // eslint-disable-next-line @next/next/no-img-element -- signed thumbnail URL
                    ? <img src={character.thumb_url ?? character.ref_url} alt="" className="h-full w-full object-cover object-[50%_10%]" />
                    : <span className="text-xl font-semibold text-[var(--muted)]" aria-hidden="true">?</span>}
                </span>
                <span className="text-[10px] text-[var(--muted)]">피규어 {index + 1}</span>
                <span className="w-full truncate text-xs font-medium">{character?.name ?? "미배정"}</span>
              </button>
              {canRemove && (
                <button type="button" onClick={() => onRemoveFigure(figure.id)} aria-label={`피규어 ${index + 1} 빼기`} title="장면에서 빼기"
                  className="absolute right-1 top-1 rounded-full bg-white/90 p-0.5 text-[var(--muted)] shadow-sm transition hover:text-[var(--danger)]">
                  <X size={12} />
                </button>
              )}
            </li>
          );
        })}
        {canAdd && (
          <li>
            <button type="button" onClick={onAddFigure}
              className="flex aspect-[1/1.32] w-full flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-[var(--border)] text-xs text-[var(--muted)] transition hover:border-[var(--accent)] hover:text-[var(--accent)]">
              <Plus size={18} aria-hidden="true" /> 인물 추가
            </button>
          </li>
        )}
      </ul>
    </div>
  );
}
