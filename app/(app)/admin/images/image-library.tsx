"use client";

import { useEffect, useRef, useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Download, FolderDown } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ChoiceButton } from "@/components/ui/choice-button";
import { EmptyState } from "@/components/ui/empty-state";
import { mergePages } from "@/lib/feed/pagination";
import {
  STORED_IMAGE_KINDS, STORED_IMAGE_PAGE_SIZE, storedImageFileName, storedImageUrl,
  type StoredImage, type StoredImageKind, type StoredImagePage,
} from "@/lib/storage/stored-images";
import { downloadOriginal } from "@/lib/ui/download-image";
import { canSaveToFolder, pickFolder, saveToFolder } from "@/lib/ui/save-to-folder";
import { useHydrated } from "@/lib/ui/use-hydrated";
import { useNearEnd } from "@/lib/ui/use-near-end";

/** Files read at the same time when everything is saved to a folder. */
const PARALLEL = 4;
const LABELS = Object.fromEntries(STORED_IMAGE_KINDS.map((kind) => [kind.id, kind.label])) as Record<StoredImageKind, string>;
const GRID = "grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4";
const CARD = "min-w-0 overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)]";
const time = new Intl.DateTimeFormat("ko-KR", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Seoul" });
const count = (value: number) => value.toLocaleString("ko-KR");
const fileSize = (bytes: number) => bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))}KB` : `${(bytes / 1024 / 1024).toFixed(1)}MB`;

async function loadPage(kind: StoredImageKind | null, cursor: string | null, signal: AbortSignal): Promise<StoredImagePage> {
  const params = new URLSearchParams();
  if (kind) params.set("kind", kind);
  if (cursor) params.set("cursor", cursor);
  const response = await fetch(`/api/admin/images?${params}`, { signal });
  if (!response.ok) throw new Error("admin images");
  return response.json();
}

export function ImageLibrary() {
  const [kind, setKind] = useState<StoredImageKind | null>(null);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [progress, setProgress] = useState<{ done: number; total: number; folder?: true } | null>(null);
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);
  const hydrated = useHydrated();
  const folders = hydrated && canSaveToFolder();
  const list = useInfiniteQuery({
    queryKey: ["admin-images", kind],
    queryFn: ({ pageParam, signal }) => loadPage(kind, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.next,
    // Reading it again would load every open page anew.
    staleTime: Infinity,
  });
  const items = list.data ? mergePages(list.data.pages) : [];
  const total = list.data?.pages[0]?.total ?? null;
  const chosen = items.filter((item) => picked.has(item.id));
  const sentinel = useNearEnd<HTMLLIElement>(() => void list.fetchNextPage(), list.hasNextPage && !list.isFetchingNextPage && !list.isFetchNextPageError);
  const waiting = list.isPending || (list.hasNextPage && !list.isFetchNextPageError);

  function choose(next: StoredImageKind | null) {
    setKind(next);
    setPicked(new Set());
  }

  function toggle(id: string) {
    setPicked((before) => {
      const next = new Set(before);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  /** One at a time: a burst of originals would fill the browser's memory. Failed ones stay picked. */
  async function save(images: StoredImage[]) {
    const failed: string[] = [];
    setProgress({ done: 0, total: images.length });
    for (const [index, image] of images.entries()) {
      if (!await downloadOriginal(storedImageUrl(image.id), storedImageFileName(image))) failed.push(image.id);
      setProgress({ done: index + 1, total: images.length });
    }
    setProgress(null);
    if (images.length > 1) setPicked(new Set(failed));
    if (failed.length) toast.error(`${count(failed.length)}장을 내려받지 못했어요. 다시 시도해 주세요.`);
    else toast.success(`${count(images.length)}장을 내려받았어요.`);
  }

  /** Every image of this kind, loaded in the list or not, page by page into one folder. */
  async function saveAll() {
    const folder = await pickFolder().catch(() => undefined);
    if (folder === null) return;
    if (!folder) { toast.error("이 폴더에는 저장할 수 없어요. 다른 폴더를 골라 주세요."); return; }
    const run = running.current = new AbortController();
    const tally = { saved: 0, skipped: 0, failed: 0 };
    let done = 0, all = total ?? 0;
    setProgress({ done, total: all, folder: true });
    try {
      let cursor: string | null = null;
      do {
        const page: StoredImagePage = await loadPage(kind, cursor, run.signal);
        all = page.total ?? all;
        const queue = [...page.items];
        await Promise.all(Array.from({ length: PARALLEL }, async () => {
          for (let image = queue.shift(); image && !run.signal.aborted; image = queue.shift()) {
            const result = await saveToFolder(folder, { url: storedImageUrl(image.id), name: storedImageFileName(image), size: image.size }, run.signal);
            if (run.signal.aborted) return;
            tally[result] += 1;
            done += 1;
            setProgress({ done, total: Math.max(all, done), folder: true });
          }
        }));
        cursor = page.next;
      } while (cursor && !run.signal.aborted);
      const summary = `새로 받은 이미지 ${count(tally.saved)}장${tally.skipped ? `, 이미 있던 이미지 ${count(tally.skipped)}장` : ""}`;
      if (run.signal.aborted) toast(`멈췄어요. ${summary}. 같은 폴더를 다시 고르면 이어서 받아요.`);
      else if (tally.failed) toast.error(`${count(tally.failed)}장을 받지 못했어요. 같은 폴더로 다시 받으면 빠진 것만 받아요.`);
      else toast.success(`모두 받았어요. ${summary}.`);
    } catch {
      if (run.signal.aborted) toast("멈췄어요. 같은 폴더를 다시 고르면 이어서 받아요.");
      else toast.error("중간에 멈췄어요. 연결과 저장 공간을 확인하고, 같은 폴더를 다시 고르면 이어서 받아요.");
      run.abort();
    } finally {
      running.current = null;
      setProgress(null);
    }
  }

  return (
    <section aria-label="이미지 목록" className="space-y-4">
      <div role="group" aria-label="이미지 종류" className="flex flex-wrap gap-2">
        {[{ id: null, label: "전체" }, ...STORED_IMAGE_KINDS].map((option) => (
          <ChoiceButton key={option.label} look="chip" selected={kind === option.id} aria-pressed={kind === option.id} disabled={!!progress} onClick={() => choose(option.id)}>{option.label}</ChoiceButton>
        ))}
      </div>

      <div className="sticky top-14 md:top-16 z-10 flex flex-wrap items-center gap-2 border-b border-[var(--border)] bg-[var(--background)] py-3">
        <p role="status" className="me-auto text-sm tabular-nums text-[var(--muted)]">
          {progress ? `내려받는 중 ${count(progress.done)} / ${count(progress.total)}`
            : total === null ? "" : `${count(total)}장 중 ${count(items.length)}장 불러옴`}
        </p>
        {progress?.folder
          ? <Button type="button" variant="outline" onClick={() => running.current?.abort()}>멈추기</Button>
          : <Button type="button" variant="outline" disabled={!folders || !items.length || !!progress} onClick={() => void saveAll()}>
              <FolderDown aria-hidden="true" className="size-4" />{kind ? `${LABELS[kind]} 전체 받기` : "전체 받기"}
            </Button>}
        <Button type="button" variant="outline" disabled={!items.length || !!progress} onClick={() => setPicked(chosen.length === items.length ? new Set() : new Set(items.map((item) => item.id)))}>
          {items.length > 0 && chosen.length === items.length ? "선택 해제" : "모두 선택"}
        </Button>
        <Button type="button" disabled={!chosen.length || !!progress} onClick={() => void save(chosen)}>
          <Download aria-hidden="true" className="size-4" />{chosen.length ? `${count(chosen.length)}장 내려받기` : "내려받기"}
        </Button>
        {hydrated && !folders && <p className="w-full text-xs text-[var(--muted)]">전체 받기는 컴퓨터의 Chrome이나 Edge에서 쓸 수 있어요.</p>}
      </div>

      {list.isSuccess && !items.length && <EmptyState>이 종류의 이미지가 없어요.</EmptyState>}
      <ul className={GRID}>
        {items.map((item) => {
          const name = `${LABELS[item.kind]}, ${time.format(new Date(item.savedAt))}`;
          return (
            <li key={item.id} className={`${CARD} relative`}>
              <a href={storedImageUrl(item.id)} target="_blank" rel="noreferrer" aria-label={`${name} 원본 보기`}
                className="block aspect-[3/4] bg-[var(--surface-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--accent)]">
                {/* eslint-disable-next-line @next/next/no-img-element -- private file, never through the image optimizer */}
                <img src={storedImageUrl(item.preview)} alt="" loading="lazy" decoding="async" className="h-full w-full object-contain" />
              </a>
              <label className="absolute left-0 top-0 grid size-11 cursor-pointer place-items-center">
                <input type="checkbox" checked={picked.has(item.id)} disabled={!!progress} onChange={() => toggle(item.id)} aria-label={`${name} 선택`} className="size-5 accent-[var(--accent)]" />
              </label>
              <div className="flex items-center gap-2 p-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{LABELS[item.kind]}</p>
                  <p className="text-xs tabular-nums text-[var(--muted)]">{time.format(new Date(item.savedAt))}</p>
                  <p className="text-xs tabular-nums text-[var(--muted)]">{fileSize(item.size)}</p>
                </div>
                <Button type="button" variant="outline" size="icon" disabled={!!progress} aria-label={`${name} 내려받기`} onClick={() => void save([item])}>
                  <Download aria-hidden="true" className="size-4" />
                </Button>
              </div>
            </li>
          );
        })}
        {waiting && Array.from({ length: STORED_IMAGE_PAGE_SIZE }, (_, index) => (
          <li key={`skeleton-${index}`} ref={index === 0 ? sentinel : null} aria-hidden="true" className={CARD}>
            <div className="aspect-[3/4] animate-pulse bg-[var(--surface-2)] motion-reduce:animate-none" />
            <div className="h-20" />
          </li>
        ))}
      </ul>
      {list.isError && (
        <div role="alert" className="flex flex-wrap items-center justify-center gap-3 py-6 text-sm">
          <span>이미지를 불러오지 못했어요.</span>
          <Button type="button" variant="outline" onClick={() => void (list.data ? list.fetchNextPage() : list.refetch())}>다시 불러오기</Button>
        </div>
      )}
    </section>
  );
}
