"use client";
import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { AuthorLink } from "@/components/profile/creator-avatar";
import { Button, ButtonLink } from "@/components/ui/button";
import { sessionQuery } from "@/lib/data/queries";
import type { CastCharacter } from "@/lib/feed/types";
import { useT } from "@/lib/i18n/client";
import { useSaveCharacter } from "./use-save-character";

/** "등장 캐릭터" in a public work's window: who made each one, and 담기 while it is shared. */
export function WorkCast({ characters, returnPath }: { characters: CastCharacter[]; returnPath: string }) {
  const t = useT();
  const signedOut = useQuery(sessionQuery).data === null;
  const { save, busy } = useSaveCharacter();
  return (
    <section aria-labelledby="detail-cast" className="space-y-2">
      <h3 id="detail-cast" className="text-xs font-semibold text-[var(--muted)]">{t("등장 캐릭터")}</h3>
      <ul className="space-y-2">
        {characters.map((character, index) => (
          <li key={character.state === "closed" ? index : character.id} className="flex items-center gap-3 rounded-lg border border-[var(--border)] p-3">
            {character.state !== "closed" && (
              // eslint-disable-next-line @next/next/no-img-element -- public image route
              <img src={character.image} alt="" loading="lazy" className="h-12 w-12 shrink-0 rounded-md bg-[var(--surface-2)] object-cover object-top" />
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">{character.state === "closed" ? t("다른 작가의 캐릭터") : character.name}</p>
              <p className="flex min-w-0 items-center gap-1 text-xs text-[var(--muted)]"><span className="shrink-0">{t("원작")}</span>
                <AuthorLink author={character.maker} fallback="클릭툰 작가" className="min-w-0" /></p>
            </div>
            {character.state === "open" && (signedOut
              ? <ButtonLink variant="outline" size="sm" href={`/login?next=${encodeURIComponent(returnPath)}`} className="min-h-10 shrink-0"><Plus aria-hidden="true" /> {t("담기")}</ButtonLink>
              : <Button variant="outline" size="sm" type="button" disabled={busy} aria-label={t("{0} 담기", character.name)} onClick={() => void save(character.id, true)} className="min-h-10 shrink-0"><Plus aria-hidden="true" /> {t("담기")}</Button>)}
            {character.state === "saved" && <span className="shrink-0 text-xs text-[var(--muted)]">{t("담았어요")}</span>}
            {character.state === "mine" && <span className="shrink-0 text-xs text-[var(--muted)]">{t("내 캐릭터")}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}
