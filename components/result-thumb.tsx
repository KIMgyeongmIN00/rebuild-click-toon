"use client";
import { useT } from "@/lib/i18n/client";
import type { SyntheticEvent } from "react";

const MAX_SIDE = 480;
const MAX_BYTES = 120 * 1024;
/** Results already handled in this tab, so a list re-render never uploads twice. */
const handled = new Set<string>();

/**
 * A finished result in a list. Shows the small thumbnail when there is one.
 * Otherwise shows the original once, makes a WebP thumbnail from it and stores
 * it (PUT /api/generations/{id}/thumb), so later visits load the small file.
 */
export function ResultThumb({ id, thumbUrl, resultUrl, alt, className }: {
  id: string;
  thumbUrl: string | null | undefined;
  resultUrl: string | null | undefined;
  alt: string;
  className?: string;
}) {
  const t = useT();
  const src = thumbUrl ?? resultUrl;
  if (!src) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- signed storage URL
    <img
      key={src}
      src={src}
      alt={t(alt)}
      className={className}
      loading="lazy"
      decoding="async"
      // CORS lets the canvas read the original; storage answers with `*`.
      crossOrigin={thumbUrl ? undefined : "anonymous"}
      onLoad={thumbUrl ? undefined : (event: SyntheticEvent<HTMLImageElement>) => void storeResultThumb(id, event.currentTarget)}
    />
  );
}

/**
 * Makes and stores the list thumbnail of my result from its loaded original.
 * The <img> must carry crossOrigin="anonymous" or the canvas cannot read it.
 * The server keeps an existing thumbnail, so calling it for a new result is safe.
 */
export async function storeResultThumb(id: string, image: HTMLImageElement) {
  if (handled.has(id)) return;
  handled.add(id);
  try {
    const thumb = await encode(image);
    if (!thumb) return;
    await fetch(`/api/generations/${id}/thumb`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ thumb }),
    });
  } catch {
    // A missing thumbnail only means the original is shown again next time.
  }
}

async function encode(image: HTMLImageElement): Promise<string | null> {
  const scale = Math.min(1, MAX_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
  if (!Number.isFinite(scale) || scale <= 0) return null;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  for (const quality of [0.82, 0.65]) {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", quality));
    // A browser without a WebP encoder returns PNG: skip rather than store a large file.
    if (!blob || blob.type !== "image/webp") return null;
    if (blob.size <= MAX_BYTES) return dataUrl(blob);
  }
  return null;
}

function dataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
