"use client";
import { useT } from "@/lib/i18n/client";
import { useState } from "react";
import { toast } from "@/lib/ui/toast";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { fileUrl } from "@/lib/image/file-url";
import { ALLOWED_MIME, MAX_BYTES } from "@/lib/storage/character-upload";
import { FRIENDLY } from "@/lib/ui/friendly-error";
import { cn } from "@/lib/utils";

/** Keeps the files the server would accept; the first refusal is told once. */
export function acceptedImages(files: FileList | null): File[] {
  const all = Array.from(files ?? []);
  const wrong = all.find((file) => !ALLOWED_MIME.includes(file.type));
  if (wrong) toast.error(FRIENDLY.imageType);
  else if (all.some((file) => file.size > MAX_BYTES)) toast.error(FRIENDLY.imageTooLarge);
  return all.filter((file) => ALLOWED_MIME.includes(file.type) && file.size <= MAX_BYTES);
}

/** One picture: click or drop to choose, click again to replace. */
export function ImageDrop({ label, value, onChange, className }: {
  label: string;
  value: File | null;
  onChange: (file: File | null) => void;
  className?: string;
}) {
  const t = useT();
  const [dragging, setDragging] = useState(false);
  const pick = (files: FileList | null) => { const [file] = acceptedImages(files); if (file) onChange(file); };
  return (
    <div className={cn("relative aspect-[3/4] w-full", className)}>
      <label
        onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => { event.preventDefault(); setDragging(false); pick(event.dataTransfer.files); }}
        className={cn("flex h-full w-full cursor-pointer items-center justify-center overflow-hidden rounded-lg border transition focus-within:ring-2 focus-within:ring-[var(--accent)]/50",
          value ? "border-[var(--accent)] bg-[var(--surface)]" : "border-dashed bg-[var(--surface)] hover:border-[var(--accent)]/50",
          !value && (dragging ? "border-[var(--accent)] bg-[var(--accent)]/10" : "border-[var(--border)]"))}
      >
        <input type="file" accept={ALLOWED_MIME.join(",")} aria-label={t("{0} 그림 올리기", t(label))} className="sr-only"
          onChange={(event) => { pick(event.target.files); event.target.value = ""; }} />
        {value ? (
          // eslint-disable-next-line @next/next/no-img-element -- local preview
          <img src={fileUrl(value)} alt={t("{0} 그림", t(label))} className="h-full w-full object-contain" />
        ) : (
          <span className="flex flex-col items-center gap-2 p-2 text-center text-xs text-[var(--muted)]">
            <Plus size={16} aria-hidden="true" /><span className="break-keep">{t("눌러서 올리거나 끌어다 놓기")}</span>
          </span>
        )}
      </label>
      {value && <Button variant="glass" size="iconSm" type="button" aria-label={t("{0} 그림 빼기", t(label))} onClick={() => onChange(null)} className="absolute right-2 top-2"><X /></Button>}
    </div>
  );
}

/** Up to `max` small reference pictures in a row. */
export function ImageRow({ label, hint, max, files, onChange }: {
  label: string;
  hint: string;
  max: number;
  files: File[];
  onChange: (files: File[]) => void;
}) {
  const t = useT();
  return (
    <section aria-label={t(label)} className="space-y-2">
      <h3 className="text-sm font-semibold">{t(label)} <span className="ml-1 text-xs font-normal text-[var(--muted)]">{t("선택 · {0}장까지", max)}</span></h3>
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3">
        {files.map((file, i) => (
          <div key={fileUrl(file)} className="relative h-16 w-16 overflow-hidden rounded-md bg-[var(--surface-2)]">
            {/* eslint-disable-next-line @next/next/no-img-element -- local preview */}
            <img src={fileUrl(file)} alt={`${t(label)} ${i + 1}`} className="h-full w-full object-cover" />
            <Button variant="glass" size="iconSm" type="button" aria-label={t("{0} {1} 빼기", t(label), i + 1)} onClick={() => onChange(files.filter((item) => item !== file))} className="absolute right-0 top-0"><X /></Button>
          </div>
        ))}
        {files.length < max && (
          <label className="flex h-16 w-16 cursor-pointer items-center justify-center rounded-md border border-dashed border-[var(--border)] text-[var(--muted)] transition focus-within:ring-2 focus-within:ring-[var(--accent)]/50 hover:border-[var(--accent)]">
            <input type="file" multiple accept={ALLOWED_MIME.join(",")} aria-label={t("{0} 넣기", t(label))} className="sr-only"
              onChange={(event) => { onChange([...files, ...acceptedImages(event.target.files)].slice(0, max)); event.target.value = ""; }} />
            <Plus size={16} aria-hidden="true" />
          </label>
        )}
        <p className="min-w-40 flex-1 break-keep text-xs text-[var(--muted)]">{t(hint)}</p>
      </div>
    </section>
  );
}
