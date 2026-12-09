"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { useInfiniteQuery, useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { FRIENDLY, friendlyMessage } from "@/lib/ui/friendly-error";
import { galleryQuery, invalidatePublicTitles, queryKeys, type GalleryItem, type GalleryPage } from "@/lib/data/queries";
import { ResultThumb } from "@/components/result-thumb";
import { ResultDetailDialog, providerLabel } from "@/components/result-detail-dialog";
import { VISIBILITY_LABELS, type Visibility } from "@/lib/pose/saved-scenes";
import { useHydrated } from "@/lib/ui/use-hydrated";
import { Download, Globe, Images, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { downloadBaseName, downloadGenerationResult, nextDownloadFileName } from "@/lib/ui/download-image";

const DOWNLOAD_ERRORS = {
  missing: "원본 이미지를 찾을 수 없어요. 새로고침 후 다시 시도해 주세요.",
  failed: "이미지를 내려받지 못했어요. 잠시 후 다시 시도해 주세요.",
} as const;


export default function GalleryPage() {
  // Cached across visits; a finished generation refreshes it.
  const gallery = useInfiniteQuery(galleryQuery);
  const hydrated = useHydrated();
  const items: GalleryItem[] | null = !hydrated || gallery.isPending ? null : gallery.data?.pages.flatMap((page) => page.items) ?? [];
  // Load the next page when the end of the grid comes near.
  const moreRef = useRef<HTMLDivElement>(null);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = gallery;
  useEffect(() => {
    const target = moreRef.current;
    if (!target || !hasNextPage) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting) && !isFetchingNextPage) void fetchNextPage();
    }, { rootMargin: "600px 0px" });
    observer.observe(target);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);
  const loadError = gallery.isError ? friendlyMessage(gallery.error, FRIENDLY.galleryLoad) : null;
  const [zoomId, setZoomId] = useState<string | null>(null);
  const zoom = items?.find((item) => item.id === zoomId) ?? null;
  const client = useQueryClient();
  const [saving, setSaving] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const closeZoom = useCallback(() => setZoomId(null), []);

  // /gallery?g=<id> (the workshop's "갤러리에서 보기") opens that result.
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("g");
    if (id) setZoomId(id);
  }, []);

  function patchItem(id: string, patch: Partial<GalleryItem>) {
    client.setQueryData<InfiniteData<GalleryPage, string | null>>(queryKeys.gallery, (data) => data && {
      ...data,
      pages: data.pages.map((page) => ({ ...page, items: page.items.map((entry) => entry.id === id ? { ...entry, ...patch } : entry) })),
    });
  }

  async function changeVisibility(item: GalleryItem, visibility: Visibility) {
    if (saving || (item.visibility ?? "private") === visibility) return;
    setSaving(true);
    const response = await fetch(`/api/generations/${item.id}/visibility`, {
      method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ visibility }),
    }).catch(() => null);
    setSaving(false);
    if (!response?.ok) { toast.error(FRIENDLY.visibilityFailed); return; }
    patchItem(item.id, { visibility });
    void client.invalidateQueries({ queryKey: ["feed"] });
    toast.success(`${VISIBILITY_LABELS[visibility]}(으)로 바꿨어요.`);
  }

  // Same original and file name as the workshop's download (카일-1.png …); the server re-signs the owner's original.
  async function downloadOriginal(item: GalleryItem) {
    if (downloadingId) return;
    setDownloadingId(item.id);
    let storage: Storage | null = null;
    try { storage = window.localStorage; } catch { /* storage blocked */ }
    const result = await downloadGenerationResult(item.id, nextDownloadFileName(downloadBaseName([item.character_name]), storage));
    setDownloadingId(null);
    if (result !== "saved") toast.error(DOWNLOAD_ERRORS[result]);
  }

  useEffect(() => {
    if (loadError && loadError !== FRIENDLY.galleryLogin) toast.error(loadError);
  }, [loadError]);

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
            <div key={g.id} className="relative">
              <button
                type="button"
                onClick={() => setZoomId(g.id)}
                className="group block w-full overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] text-left transition hover:border-[var(--accent)]"
              >
                <div className="relative aspect-square w-full bg-black">
                  {(g.visibility ?? "private") !== "private" && (
                    <span className="absolute left-2 top-2 flex items-center gap-1 rounded-full bg-[var(--accent)] px-2 py-1 text-[10px] font-medium text-[var(--accent-fg)]"><Globe size={10} aria-hidden="true" />{VISIBILITY_LABELS[g.visibility!]}</span>
                  )}
                  <ResultThumb
                    id={g.id}
                    thumbUrl={g.thumb_url}
                    resultUrl={g.result_url}
                    alt={g.character_name}
                    className="h-full w-full object-contain"
                  />
                </div>
                {g.title && <p className="truncate px-3 pt-2 text-xs font-semibold">{g.title}</p>}
                <div className="flex items-center justify-between px-3 py-2 text-xs">
                  <span className="truncate">{g.character_name}</span>
                  <span className="text-[var(--muted)]">
                    {providerLabel(g.provider)}
                  </span>
                </div>
              </button>
              {/* A sibling of the card button, not inside it: downloading never opens the detail.
                  Stays clickable while disabled so the click cannot fall through to the card. */}
              <Button
                type="button" variant="secondary" size="icon"
                aria-label={`${g.character_name} 원본 내려받기`} title="원본 내려받기"
                disabled={downloadingId === g.id}
                onClick={(event) => { event.stopPropagation(); void downloadOriginal(g); }}
                className="absolute right-2 top-2 h-10 w-10 rounded-md border border-[var(--border)] bg-[var(--surface)]/90 shadow-sm backdrop-blur-sm hover:bg-[var(--surface)] disabled:pointer-events-auto disabled:cursor-wait"
              >
                <Download aria-hidden="true" />
              </Button>
            </div>
          ))}
        </div>
      )}

      {items && items.length > 0 && hasNextPage && (
        <div ref={moreRef} className="mt-6 flex justify-center">
          <button
            type="button"
            onClick={() => void fetchNextPage()}
            disabled={isFetchingNextPage}
            className="rounded-full border border-[var(--border)] px-5 py-2 text-sm text-[var(--muted)] transition hover:border-[var(--accent)] hover:text-[var(--foreground)] disabled:opacity-60"
          >
            {isFetchingNextPage ? "불러오는 중…" : "더 보기"}
          </button>
        </div>
      )}

      {zoom && (
        <ResultDetailDialog
          key={zoom.id}
          item={zoom}
          onClose={closeZoom}
          onTitleSaved={(title) => { patchItem(zoom.id, { title }); invalidatePublicTitles(client); }}
          visibilitySaving={saving}
          onVisibility={(visibility) => void changeVisibility(zoom, visibility)}
          downloading={downloadingId === zoom.id}
          onDownload={() => void downloadOriginal(zoom)}
        />
      )}
    </main>
  );
}
