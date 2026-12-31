"use client";
import { useT } from "@/lib/i18n/client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "@/lib/ui/toast";
import { useQuery } from "@tanstack/react-query";
import { FRIENDLY, friendlyMessage } from "@/lib/ui/friendly-error";
import { charactersQuery, sessionQuery } from "@/lib/data/queries";
import { useHydrated } from "@/lib/ui/use-hydrated";
import { Plus, Trash2, UsersRound } from "lucide-react";
import { Button, ButtonLink } from "@/components/ui/button";
import { CharacterCard } from "@/components/characters/character-card";
import { CharacterWithUrls } from "@/types/character";
import {
  listLocalCharacters,
  deleteLocalCharacter,
  type LocalCharacter,
} from "@/lib/local/characters";
import { EmptyState } from "@/components/ui/empty-state";

export default function CharactersPage() {
  const t = useT();
  // Signed-in characters come from the shared cache (also used by the workroom).
  const session = useQuery(sessionQuery);
  const hydrated = useHydrated();
  const authed = !hydrated || session.isPending ? null : !!session.data;
  const server = useQuery({ ...charactersQuery, enabled: authed === true });
  const items: CharacterWithUrls[] | null = authed === null ? null : !authed ? [] : server.isPending ? null : server.data ?? [];
  const [locals, setLocals] = useState<LocalCharacter[] | null>(null);

  useEffect(() => {
    if (server.isError) toast.error(friendlyMessage(server.error, FRIENDLY.charactersLoad));
  }, [server.isError, server.error]);

  useEffect(() => {
    // 미로그인: 브라우저에 보관된 로컬 캐릭터
    if (authed === false) void listLocalCharacters().catch(() => []).then(setLocals);
  }, [authed]);

  async function removeLocal(id: string) {
    await deleteLocalCharacter(id);
    setLocals((cur) => (cur ?? []).filter((c) => c.id !== id));
  }

  const mine = (items ?? []).filter((c) => !c.shared);
  const saved = (items ?? []).filter((c) => c.shared);
  const loading = items === null || (authed === false && locals === null);
  const isEmpty =
    !loading && (items?.length ?? 0) === 0 && (locals?.length ?? 0) === 0;

  return (
    <main className="mx-auto w-full max-w-6xl px-5 py-10 sm:px-8 sm:py-12">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-2 text-xs font-semibold text-[var(--accent)]">MY CHARACTERS</p>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{t("캐릭터 보관함")}</h1>
          <p className="mt-2 text-sm text-[var(--muted)]">{t("나만의 캐릭터를 모아두고 장면에 불러와 보세요.")}</p>
        </div>
        <ButtonLink href="/characters/new">
            <Plus />{t("새 캐릭터")}
          </ButtonLink>
      </div>

      {loading && (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div
              key={i}
              className="aspect-square animate-pulse rounded-lg bg-[var(--surface-2)]"
            />
          ))}
        </div>
      )}

      {isEmpty && (
        <EmptyState icon={<UsersRound />} title={t("아직 캐릭터가 없어요")} action={<ButtonLink href="/characters/new" variant="outline"><Plus />{t("새 캐릭터")}</ButtonLink>}>
          {t("새 캐릭터를 추가하고 나만의 장면을 만들어 보세요.")}
        </EmptyState>
      )}

      {!loading && saved.length > 0 && <h2 className="mb-3 text-sm font-semibold">{t("내 캐릭터")}</h2>}
      {!loading && saved.length > 0 && !mine.length && <p className="text-sm text-[var(--muted)]">{t("아직 직접 만든 캐릭터가 없어요.")}</p>}
      {!loading && (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
          {mine.map((c) => (
            <CharacterCard key={c.id} c={c} />
          ))}
          {(locals ?? []).map((c) => {
            const prim = c.images.front ?? c.images.side ?? c.images.back;
            const url = prim ? URL.createObjectURL(prim) : "";
            return (
              <div key={c.id} className="group relative">
                {/* 서버 캐릭터 카드(CharacterCard)와 동일한 모양 */}
                <Link
                  href={`/workshop?character=${encodeURIComponent(c.id)}`}
                  className="block overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)] transition hover:border-[var(--accent)]"
                >
                  <div className="relative aspect-square w-full bg-[var(--surface-2)]">
                    {url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={url}
                        alt={c.name}
                        className="absolute inset-0 h-full w-full object-cover transition group-hover:scale-[1.02]"
                      />
                    ) : null}
                  </div>
                  <div className="space-y-1 p-3">
                    <div className="truncate text-sm font-medium">{c.name}</div>
                    <div className="truncate text-xs text-[var(--muted)]">
                      {c.meta?.mainConcept || "—"}
                    </div>
                  </div>
                </Link>
                <Button variant="glass" size="icon"
                  type="button"
                  title={t("삭제")}
                  onClick={() => removeLocal(c.id)}
                  className="absolute right-2 top-2 sm:hidden sm:group-hover:inline-flex sm:focus:inline-flex"
                >
                  <Trash2 size={13} />
                </Button>
              </div>
            );
          })}
        </div>
      )}

      {saved.length > 0 && (
        <section className="mt-10">
          <h2 className="text-sm font-semibold">{t("담은 캐릭터")}</h2>
          <p className="mb-3 mt-1 text-xs text-[var(--muted)]">{t("다른 작가가 공유한 캐릭터예요. 작가가 공유를 끝내면 여기서 사라져요.")}</p>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
            {saved.map((c) => <CharacterCard key={c.id} c={c} />)}
          </div>
        </section>
      )}
    </main>
  );
}
