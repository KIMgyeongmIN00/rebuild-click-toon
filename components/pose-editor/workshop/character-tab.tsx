"use client";

import Link from "next/link";
import { Plus } from "lucide-react";
import type { CharacterWithUrls } from "@/types/character";
import type { Figure } from "@/types/pose";
import { SceneFigures } from "../scene-figures";
import { EXAMPLE_CHARACTERS, type ExampleCharacter } from "@/lib/characters/examples";
import { Button } from "@/components/ui/button";
import { ChoiceButton } from "@/components/ui/choice-button";

/** 캐릭터 tab: the scene's figure slots, then a grid of the user's characters. */
export function CharacterTab({ figures, characters, loading, selectedFigureId, onSelectFigure, onAddFigure, onRemoveFigure, onAssignCharacter, onUseExample, creatingExample }: {
  figures: Figure[];
  characters: CharacterWithUrls[];
  loading: boolean;
  selectedFigureId: string | null;
  onSelectFigure: (figureId: string) => void;
  onAddFigure: () => void;
  onRemoveFigure: (figureId: string) => void;
  onAssignCharacter: (figureId: string, characterId: string) => void;
  /** Turns a starter character into the user's own and assigns it (W7). */
  onUseExample: (example: ExampleCharacter) => void;
  /** Id of the example being created, if any. */
  creatingExample: string | null;
}) {
  const targetIndex = Math.max(0, figures.findIndex((figure) => figure.id === selectedFigureId));
  const target = figures[targetIndex];
  return (
    <div className="space-y-5">
      <section aria-label="장면 속 인물" className="space-y-2">
        <h2 className="text-sm font-semibold">장면 속 인물</h2>
        <SceneFigures figures={figures} characters={characters} selectedFigureId={selectedFigureId}
          onSelectFigure={onSelectFigure} onAddFigure={onAddFigure} onRemoveFigure={onRemoveFigure} />
      </section>
      <section aria-label="내 캐릭터" className="@container space-y-2">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-sm font-semibold">내 캐릭터</h2>
          {target && <span className="text-[10px] text-[var(--muted)]">누르면 피규어 {targetIndex + 1}에 배정</span>}
        </div>
        {loading ? <p className="text-xs text-[var(--muted)]">캐릭터를 불러오는 중이에요…</p> : characters.length === 0 ? (
          <div className="space-y-2">
            <p className="text-xs text-[var(--muted)]">아직 캐릭터가 없어요. 예시 캐릭터로 바로 시작하거나 새로 만들어 보세요.</p>
            <ul className="grid grid-cols-3 gap-2">
              {EXAMPLE_CHARACTERS.map((example) => (
                <li key={example.id}>
                  <Button variant="plain" type="button" disabled={!!creatingExample} onClick={() => onUseExample(example)} title={`${example.name}로 시작하기`}
                    className="flex w-full flex-col items-center gap-1 rounded-lg border border-[var(--border)] p-2 transition hover:border-[var(--accent)] disabled:opacity-60">
                    <span className="aspect-square w-full overflow-hidden rounded-lg bg-[var(--surface-2)]">
                      {/* eslint-disable-next-line @next/next/no-img-element -- static example image */}
                      <img src={example.image} alt="" className="h-full w-full object-cover object-[50%_8%]" />
                    </span>
                    <span className="text-[11px]">{creatingExample === example.id ? "만드는 중…" : example.name}</span>
                    <span className="rounded bg-[var(--surface-2)] px-2 text-[9px] text-[var(--muted)]">예시</span>
                  </Button>
                </li>
              ))}
              <li className="col-span-3">
                <Link href="/characters/new" className="flex w-full items-center justify-center gap-1 rounded-md border border-dashed border-[var(--border)] py-3 text-xs text-[var(--muted)] transition hover:border-[var(--accent)] hover:text-[var(--accent)]">
                  <Plus size={15} aria-hidden="true" /> 새 캐릭터 만들기
                </Link>
              </li>
            </ul>
          </div>
        ) : (
          <ul className="grid grid-cols-3 gap-2 @md:grid-cols-4">
            {characters.map((character) => {
              const assignedTo = figures.findIndex((figure) => figure.characterId === character.id);
              return (
                <li key={character.id}>
                  <ChoiceButton look="card" selected={target?.characterId === character.id} type="button" disabled={!target} onClick={() => target && onAssignCharacter(target.id, character.id)}
                    aria-pressed={target?.characterId === character.id}
                    className="group relative flex w-full flex-col items-center gap-1 p-2">
                    <span className="aspect-square w-full overflow-hidden rounded-lg bg-[var(--surface-2)]">
                      {/* eslint-disable-next-line @next/next/no-img-element -- signed thumbnail URL */}
                      {(character.thumb_url || character.ref_url) && <img src={character.thumb_url ?? character.ref_url ?? undefined} alt="" className="h-full w-full object-cover" />}
                    </span>
                    <span className="w-full truncate text-center text-[11px]">{character.name}</span>
                    {assignedTo >= 0 && <span className="absolute left-1 top-1 rounded bg-[var(--accent)] px-2 text-[9px] font-medium text-[var(--accent-fg)]">피규어 {assignedTo + 1}</span>}
                  </ChoiceButton>
                </li>
              );
            })}
            <li>
              <Link href="/characters/new" className="flex aspect-[1/1.2] w-full flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-[var(--border)] text-[11px] text-[var(--muted)] transition hover:border-[var(--accent)] hover:text-[var(--accent)]">
                <Plus size={18} aria-hidden="true" /> 캐릭터 등록
              </Link>
            </li>
          </ul>
        )}
      </section>
    </div>
  );
}
