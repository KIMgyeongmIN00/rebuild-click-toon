"use client";

import { useT } from "@/lib/i18n/client";
import type { ReactNode } from "react";
import { Download, Images, RefreshCw } from "lucide-react";
import { GenerationFeedback } from "@/components/result-feedback";
import { Button, ButtonLink } from "@/components/ui/button";

/** Icon with its name in a bubble above it on hover or focus. */
function Tip({ label, children }: { label: string; children: ReactNode }) {
  const t = useT();
  return (
    <span className="group relative inline-flex">
      {children}
      <span role="tooltip" className="pointer-events-none absolute bottom-full left-1/2 z-20 mb-1 -translate-x-1/2 whitespace-nowrap rounded-md bg-[var(--foreground)] px-2 py-1 text-[11px] text-[var(--on-dark)] opacity-0 shadow transition group-hover:opacity-100 group-focus-within:opacity-100">{t(label)}</span>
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
  const t = useT();
  return (
    <div data-result-ui className="pointer-events-auto absolute bottom-4 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2 rounded-full bg-[var(--stage)]/30 p-2 backdrop-blur-sm">
      <Tip label={retrying ? t("같은 조건으로 생성 중") : t("같은 조건으로 재시도")}>
        <Button variant="float" size="iconLg" type="button" aria-label={t("같은 조건으로 재시도{0}", retryRemaining !== null ? t(" (남은 {0}회)", retryRemaining) : "")} disabled={!canRetry || retrying} onClick={onRetry}>
          <RefreshCw size={17} className={retrying ? "animate-spin" : ""} aria-hidden="true" />
          {retryRemaining !== null && <span aria-hidden="true" className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--accent)] px-1 text-[10px] font-semibold text-[var(--accent-fg)]">{retryRemaining}</span>}
        </Button>
      </Tip>
      <Tip label={t("내려받기")}>
        <Button variant="float" size="iconLg" type="button" aria-label={t("결과 이미지 내려받기 (PNG)")} onClick={onDownload}><Download size={17} aria-hidden="true" /></Button>
      </Tip>
      <Tip label={t("갤러리에서 보기")}>
        <ButtonLink variant="float" size="iconLg" href={galleryHref} aria-label={t("갤러리에서 보기")}><Images size={17} aria-hidden="true" /></ButtonLink>
      </Tip>
      {generationId && <GenerationFeedback key={generationId} id={generationId} variant="toolbar" tip={(label, child) => <Tip label={t(label)}>{child}</Tip>} />}
    </div>
  );
}

/** Kept here for the workshop page; the flow is shared with 내 작품 in lib/ui/download-image.ts. */
export { downloadAsPng } from "@/lib/ui/download-image";
