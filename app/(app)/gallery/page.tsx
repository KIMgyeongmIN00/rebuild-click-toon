"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { FRIENDLY, FriendlyError, friendlyMessage } from "@/lib/ui/friendly-error";
import { PROVIDER_LABELS, Provider } from "@/lib/providers/types";
import { Images, Plus } from "lucide-react";

const providerLabel = (p: string) => PROVIDER_LABELS[p as Provider] ?? p;

type GalleryItem = {
  id: string;
  character_id: string;
  character_name: string;
  provider: string;
  model: string;
  created_at: string;
  result_url: string;
};

export default function GalleryPage() {
  const [items, setItems] = useState<GalleryItem[] | null>(null);
  const [zoom, setZoom] = useState<GalleryItem | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const r = await fetch("/api/generations");
        const json = await r.json();
        if (r.status === 401) throw new FriendlyError(FRIENDLY.galleryLogin);
        if (!r.ok) throw new FriendlyError(FRIENDLY.galleryLoad);
        setItems(json.items);
      } catch (e) {
        const message = friendlyMessage(e, FRIENDLY.galleryLoad);
        setLoadError(message);
        if (message !== FRIENDLY.galleryLogin) toast.error(message);
        setItems([]);
      }
    })();
  }, []);

  return (
    <main className="mx-auto w-full max-w-6xl px-5 py-10 sm:px-8 sm:py-14">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-2 text-xs font-semibold tracking-wide text-[var(--accent)]">MY COLLECTION</p>
          <h1 className="text-3xl font-semibold tracking-tight">내 작품</h1>
          <p className="mt-2 text-sm text-[var(--muted)]">내 계정에서 만든 이미지를 한곳에 모아보세요.</p>
        </div>
        <Link href="/workshop" className="inline-flex items-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-3 text-sm font-medium text-white transition hover:opacity-90">
          <Plus size={16} /> 새 장면 만들기
        </Link>
      </div>

      {items === null && (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div
              key={i}
              className="aspect-square animate-pulse rounded-2xl bg-[var(--surface-2)]"
            />
          ))}
        </div>
      )}

      {items && items.length === 0 && (
        <div className="flex flex-col items-center rounded-3xl border border-[var(--border)] bg-[var(--surface)] px-6 py-20 text-center">
          <span className="mb-5 rounded-2xl bg-[var(--surface-2)] p-4 text-[var(--accent)]"><Images size={24} /></span>
          <p className="font-semibold">{loadError ? "작품을 확인할 수 없어요" : "아직 만들어진 작품이 없어요"}</p>
          <p className="mt-2 text-sm text-[var(--muted)]">{loadError ?? "첫 장면을 만들고 이곳에 차곡차곡 모아보세요."}</p>
          <Link href={loadError === "로그인 후 내 작품을 확인할 수 있어요." ? "/login" : "/"} className="mt-5 text-sm font-semibold text-[var(--accent)] hover:underline">
            {loadError === "로그인 후 내 작품을 확인할 수 있어요." ? "로그인하기 →" : "포즈 작업실로 가기 →"}
          </Link>
        </div>
      )}

      {items && items.length > 0 && (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
          {items.map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={() => setZoom(g)}
              className="group overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] text-left transition hover:border-[var(--accent)]"
            >
              <div className="aspect-square w-full bg-black">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={g.result_url}
                  alt={g.character_name}
                  className="h-full w-full object-contain"
                />
              </div>
              <div className="flex items-center justify-between px-3 py-2 text-xs">
                <span className="truncate">{g.character_name}</span>
                <span className="text-[var(--muted)]">
                  {providerLabel(g.provider)}
                </span>
              </div>
            </button>
          ))}
        </div>
      )}

      {zoom && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-6"
          onClick={() => setZoom(null)}
        >
          <div
            className="flex max-h-full max-w-3xl flex-col gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={zoom.result_url}
              alt={zoom.character_name}
              className="max-h-[80vh] rounded-lg object-contain"
            />
            <div className="flex items-center justify-between text-sm text-[var(--muted)]">
              <span>
                {zoom.character_name} · {providerLabel(zoom.provider)} (
                {zoom.model})
              </span>
              <Link
                href={`/characters/${zoom.character_id}`}
                className="text-[var(--accent)] hover:underline"
              >
                캐릭터 보기 →
              </Link>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
