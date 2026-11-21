"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { FRIENDLY, FriendlyError, friendlyMessage } from "@/lib/ui/friendly-error";
import { Plus, Trash2, UsersRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CharacterCard } from "@/components/characters/character-card";
import { CharacterWithUrls } from "@/types/character";
import { browserSupabase } from "@/lib/supabase/browser";
import {
  listLocalCharacters,
  deleteLocalCharacter,
  type LocalCharacter,
} from "@/lib/local/characters";

export default function CharactersPage() {
  const [items, setItems] = useState<CharacterWithUrls[] | null>(null);
  const [locals, setLocals] = useState<LocalCharacter[] | null>(null);
  const [authed, setAuthed] = useState<boolean | null>(null);

  useEffect(() => {
    (async () => {
      const { data } = await browserSupabase().auth.getUser();
      const isAuthed = !!data.user;
      setAuthed(isAuthed);
      if (!isAuthed) {
        // 미로그인: 브라우저에 보관된 로컬 캐릭터
        setLocals(await listLocalCharacters().catch(() => []));
        setItems([]);
        return;
      }
      try {
        const r = await fetch("/api/characters");
        const json = await r.json();
        if (!r.ok) throw new FriendlyError(r.status === 401 ? FRIENDLY.login : FRIENDLY.charactersLoad);
        setItems(json.items);
      } catch (e) {
        toast.error(friendlyMessage(e, FRIENDLY.charactersLoad));
        setItems([]);
      }
    })();
  }, []);

  async function removeLocal(id: string) {
    await deleteLocalCharacter(id);
    setLocals((cur) => (cur ?? []).filter((c) => c.id !== id));
  }

  const loading = items === null || (authed === false && locals === null);
  const isEmpty =
    !loading && (items?.length ?? 0) === 0 && (locals?.length ?? 0) === 0;

  return (
    <main className="mx-auto w-full max-w-6xl px-5 py-10 sm:px-8 sm:py-12">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-2 text-xs font-semibold tracking-[0.14em] text-[var(--accent)]">MY CHARACTERS</p>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">캐릭터 보관함</h1>
          <p className="mt-2 text-sm text-[var(--muted)]">나만의 캐릭터를 모아두고 장면에 불러와 보세요.</p>
        </div>
        <Link href="/characters/new">
          <Button>
            <Plus />새 캐릭터
          </Button>
        </Link>
      </div>

      {loading && (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div
              key={i}
              className="aspect-square animate-pulse rounded-2xl bg-[var(--surface-2)]"
            />
          ))}
        </div>
      )}

      {isEmpty && (
        <div className="flex flex-col items-center rounded-3xl border border-dashed border-[var(--border)] bg-[var(--surface)] px-6 py-20 text-center">
          <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--surface-2)] text-[var(--accent)]"><UsersRound size={25} /></div>
          <p className="font-semibold">아직 캐릭터가 없어요</p>
          <p className="mt-2 text-sm text-[var(--muted)]">새 캐릭터를 추가하고 나만의 장면을 만들어 보세요.</p>
          <Link href="/characters/new" className="mt-6"><Button variant="outline"><Plus />새 캐릭터</Button></Link>
        </div>
      )}

      {!loading && (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
          {(items ?? []).map((c) => (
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
                  className="block overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] transition hover:border-[var(--accent)]"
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
                <button
                  type="button"
                  title="삭제"
                  onClick={() => removeLocal(c.id)}
                  className="absolute right-2 top-2 rounded-lg bg-black/60 p-2 text-white sm:hidden sm:group-hover:block sm:focus:block"
                >
                  <Trash2 size={13} />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </main>
  );
}
