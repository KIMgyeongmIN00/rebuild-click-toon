"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { Download, Images, RefreshCw } from "lucide-react";
import { GenerationFeedback } from "@/components/result-feedback";

const ICON_BUTTON = "flex h-10 w-10 items-center justify-center rounded-full border border-white/80 bg-white/90 text-[#403a43] shadow-sm backdrop-blur-sm transition hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#756487] disabled:cursor-not-allowed disabled:opacity-40";

/** Icon with its name in a bubble above it on hover or focus. */
function Tip({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span className="group relative inline-flex">
      {children}
      <span role="tooltip" className="pointer-events-none absolute bottom-full left-1/2 z-20 mb-1 -translate-x-1/2 whitespace-nowrap rounded-md bg-[#1a1523] px-2 py-1 text-[11px] text-white opacity-0 shadow transition group-hover:opacity-100 group-focus-within:opacity-100">{label}</span>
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
  /** The shown result; its rating buttons appear when the server allows feedback on it. */
  generationId: string | null;
};

/** Icons under the canvas while a result is shown: retry with the same settings, download as PNG, open in the gallery, rate it. */
export function ResultToolbar({ retryRemaining, retrying, canRetry, onRetry, onDownload, galleryHref, generationId }: ResultToolbarProps) {
  return (
    <div data-result-ui className="pointer-events-auto absolute bottom-4 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2 rounded-full bg-black/30 p-2 backdrop-blur-sm">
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
      {generationId && <GenerationFeedback key={generationId} id={generationId} variant="toolbar" buttonClass={ICON_BUTTON} tip={(label, child) => <Tip label={label}>{child}</Tip>} />}
    </div>
  );
}

/** Kept here for the workshop page; the flow is shared with 내 작품 in lib/ui/download-image.ts. */
export { downloadAsPng } from "@/lib/ui/download-image";
