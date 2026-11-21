"use client";

import Link from "next/link";
import { Plus } from "lucide-react";
import type { CharacterWithUrls } from "@/types/character";
import type { Figure } from "@/types/pose";
import { SceneFigures } from "../scene-figures";

/** 캐릭터 tab: the scene's figure slots, then a grid of the user's characters. */
export function CharacterTab({ figures, characters, loading, selectedFigureId, onSelectFigure, onAddFigure, onRemoveFigure, onAssignCharacter }: {
  figures: Figure[];
  characters: CharacterWithUrls[];
  loading: boolean;
  selectedFigureId: string | null;
  onSelectFigure: (figureId: string) => void;
  onAddFigure: () => void;
  onRemoveFigure: (figureId: string) => void;
  onAssignCharacter: (figureId: string, characterId: string) => void;
}) {
  const targetIndex = Math.max(0, figures.findIndex((figure) => figure.id === selectedFigureId));
  const target = figures[targetIndex];
  return (
    <div className="space-y-5">
      <section aria-label="장면 속 인물" className="space-y-2">
        <h2 className="text-sm font-semibold">장면 속 인물</h2>
        <SceneFigures figures={figures} characters={characters} selectedFigureId={selectedFigureId} loading={loading}
          onSelectFigure={onSelectFigure} onAddFigure={onAddFigure} onRemoveFigure={onRemoveFigure} onAssignCharacter={onAssignCharacter} />
      </section>
      <section aria-label="내 캐릭터" className="space-y-2">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-sm font-semibold">내 캐릭터</h2>
          {target && <span className="text-[10px] text-[var(--muted)]">누르면 피규어 {targetIndex + 1}에 배정</span>}
        </div>
        {loading ? <p className="text-xs text-[var(--muted)]">캐릭터를 불러오는 중이에요…</p> : (
          <ul className="grid grid-cols-3 gap-2">
            {characters.map((character) => {
              const assignedTo = figures.findIndex((figure) => figure.characterId === character.id);
              return (
                <li key={character.id}>
                  <button type="button" disabled={!target} onClick={() => target && onAssignCharacter(target.id, character.id)}
                    aria-pressed={target?.characterId === character.id}
                    className={`group relative flex w-full flex-col items-center gap-1 rounded-xl border p-1.5 transition ${target?.characterId === character.id ? "border-[var(--accent)] bg-[var(--accent)]/10" : "border-[var(--border)] hover:border-[var(--accent)]/60"}`}>
                    <span className="aspect-square w-full overflow-hidden rounded-lg bg-[var(--surface-2)]">
                      {/* eslint-disable-next-line @next/next/no-img-element -- signed thumbnail URL */}
                      {(character.thumb_url || character.ref_url) && <img src={character.thumb_url ?? character.ref_url} alt="" className="h-full w-full object-cover" />}
                    </span>
                    <span className="w-full truncate text-center text-[11px]">{character.name}</span>
                    {assignedTo >= 0 && <span className="absolute left-1 top-1 rounded-full bg-[var(--accent)] px-1.5 text-[9px] font-medium text-[var(--accent-fg)]">피규어 {assignedTo + 1}</span>}
                  </button>
                </li>
              );
            })}
            <li>
              <Link href="/characters/new" className="flex aspect-[1/1.2] w-full flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-[var(--border)] text-[11px] text-[var(--muted)] transition hover:border-[var(--accent)] hover:text-[var(--accent)]">
                <Plus size={18} aria-hidden="true" /> 캐릭터 등록
              </Link>
            </li>
          </ul>
        )}
      </section>
    </div>
  );
}
