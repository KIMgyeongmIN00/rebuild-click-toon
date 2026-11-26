"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { Download, Images, RefreshCw } from "lucide-react";

const ICON_BUTTON = "flex h-10 w-10 items-center justify-center rounded-full border border-white/80 bg-white/90 text-[#403a43] shadow-sm backdrop-blur-sm transition hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#756487] disabled:cursor-not-allowed disabled:opacity-40";

/** Icon with its name in a bubble above it on hover or focus. */
function Tip({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span className="group relative inline-flex">
      {children}
      <span role="tooltip" className="pointer-events-none absolute bottom-full left-1/2 z-20 mb-1.5 -translate-x-1/2 whitespace-nowrap rounded-md bg-[#1a1523] px-2 py-1 text-[11px] text-white opacity-0 shadow transition group-hover:opacity-100 group-focus-within:opacity-100">{label}</span>
    </span>
  );
}

type ResultToolbarProps = {
  /** null when the retry count could not be read. */
  retryRemaining: number | null;
  retrying: boolean;
  canRetry: boolean;
  onRetry: () => void;
  onDownload: () => void;
  galleryHref: string;
};

/** Icons under the canvas while a result is shown: retry with the same settings, download as PNG, open in the gallery. */
export function ResultToolbar({ retryRemaining, retrying, canRetry, onRetry, onDownload, galleryHref }: ResultToolbarProps) {
  return (
    <div data-result-ui className="pointer-events-auto absolute bottom-4 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2 rounded-full bg-black/30 p-1.5 backdrop-blur-sm">
      <Tip label={retrying ? "같은 조건으로 생성 중" : "같은 조건으로 재시도"}>
        <button type="button" aria-label={`같은 조건으로 재시도${retryRemaining !== null ? ` (남은 ${retryRemaining}회)` : ""}`} disabled={!canRetry || retrying} onClick={onRetry} className={`${ICON_BUTTON} relative`}>
          <RefreshCw size={17} className={retrying ? "animate-spin" : ""} aria-hidden="true" />
          {retryRemaining !== null && <span aria-hidden="true" className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--accent)] px-1 text-[10px] font-semibold text-[var(--accent-fg)]">{retryRemaining}</span>}
        </button>
      </Tip>
      <Tip label="내려받기">
        <button type="button" aria-label="결과 이미지 내려받기 (PNG)" onClick={onDownload} className={ICON_BUTTON}><Download size={17} aria-hidden="true" /></button>
      </Tip>
      <Tip label="갤러리에서 보기">
        <Link href={galleryHref} aria-label="갤러리에서 보기" className={ICON_BUTTON}><Images size={17} aria-hidden="true" /></Link>
      </Tip>
    </div>
  );
}

/** Saves an image as PNG. Falls back to the original file when the image cannot be redrawn. */
export async function downloadAsPng(url: string, filename: string) {
  const save = (href: string) => {
    const link = document.createElement("a");
    link.href = href;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };
  try {
    const blob = await (await fetch(url)).blob();
    const bitmap = await createImageBitmap(blob);
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
    bitmap.close();
    const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!png) throw new Error("encode failed");
    const href = URL.createObjectURL(png);
    save(href);
    setTimeout(() => URL.revokeObjectURL(href), 10_000);
  } catch {
    save(url);
  }
}
