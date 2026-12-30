"use client";

import { useT } from "@/lib/i18n/client";
import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { Download, Globe, ImageOff, Lock, PencilRuler, X } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { ResultTitleForm } from "@/components/result-title-form";
import { ExtraPrompt } from "@/components/extra-prompt";
import { GenerationFeedback } from "@/components/result-feedback";
import { GENRE_IDS, GENRE_LABELS, type GenreId } from "@/lib/feed/genres";
import { VISIBILITIES, VISIBILITY_LABELS, type Visibility } from "@/lib/pose/saved-scenes";
import { PROVIDER_LABELS, type Provider } from "@/lib/providers/types";
import type { GalleryItem } from "@/lib/data/queries";
import { useDialogFocus } from "@/lib/ui/use-dialog-focus";
import { cn } from "@/lib/utils";
import { ChoiceButton } from "@/components/ui/choice-button";

const VISIBILITY_HINTS: Record<Visibility, string> = {
  private: "나만 볼 수 있어요.",
  composition: "홈 피드에 그림과 생성 설정이 공개돼요. 추가 지시(프롬프트)는 숨겨요.",
  with_image: "홈 피드에 그림, 생성 설정, 추가 지시(프롬프트)까지 모두 공개돼요.",
};

export const providerLabel = (p: string) => PROVIDER_LABELS[p as Provider] ?? p;

/** Every block of the info column shares this padding; the column's divide-y draws the lines between them. */
const SECTION = "space-y-2 p-5 text-sm";

/**
 * Who sees this result. Its own block so later notes under the hint (data use, etc.)
 * have one place to go.
 */
function ResultVisibility({ item, saving, onChange, onGenre }: { item: GalleryItem; saving: boolean; onChange: (visibility: Visibility) => void; onGenre: (genre: GenreId) => void }) {
  const t = useT();
  const current = item.visibility ?? "private";
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className={SECTION}>
      <div className="flex items-center justify-between gap-2">
        <h3 id={headingId} className="flex items-center gap-1 font-semibold">
          {current === "private" ? <Lock size={14} aria-hidden="true" /> : <Globe size={14} aria-hidden="true" />} {t("공개 범위")}
        </h3>
        {current !== "private" && <Link href={`/feed/${item.id}`} className="shrink-0 text-xs text-[var(--accent)] hover:underline">{t("공개 화면 보기 →")}</Link>}
      </div>
      <div role="radiogroup" aria-labelledby={headingId} className="grid grid-cols-3 gap-2">
        {VISIBILITIES.map((visibility) => {
          const checked = current === visibility;
          return (
            <ChoiceButton look="cell" selected={checked} key={visibility} type="button" role="radio" aria-checked={checked} disabled={saving}
              onClick={() => onChange(visibility)}
              className="h-10">
              {t(VISIBILITY_LABELS[visibility])}
            </ChoiceButton>
          );
        })}
      </div>
      <p className="text-xs text-[var(--muted)]">{t(VISIBILITY_HINTS[current])}</p>
      {current !== "private" && item.genre !== undefined && (
        <div className="space-y-2 pt-2">
          <p id={`${headingId}-genre`} className="text-xs font-semibold">{t("장르")}{!item.genre && <span className="font-normal text-[var(--muted)]"> {t("· 고르면 홈의 장르 목록에도 보여요")}</span>}</p>
          <div role="radiogroup" aria-labelledby={`${headingId}-genre`} className="flex flex-wrap gap-2">
            {GENRE_IDS.map((id) => (
              <ChoiceButton look="chip" selected={item.genre === id} key={id} type="button" role="radio" aria-checked={item.genre === id} disabled={saving} onClick={() => onGenre(id)}
                >{t(GENRE_LABELS[id])}</ChoiceButton>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

/** The picture, contained in its stage at any aspect ratio. Mount with `key={item.id}`. */
function ResultPicture({ item }: { item: GalleryItem }) {
  const t = useT();
  const src = item.result_url ?? item.thumb_url;
  const [state, setState] = useState<"loading" | "loaded" | "failed">(src ? "loading" : "failed");
  return (
    <div className={`relative flex min-h-48 items-center justify-center bg-[var(--canvas-surround)] p-4 md:h-full md:min-h-0 md:p-6 ${state === "loading" ? "animate-pulse" : ""}`}>
      {state === "failed" ? (
        <p className="flex flex-col items-center gap-2 text-sm text-[var(--muted)]">
          <ImageOff size={24} aria-hidden="true" />
          {t("이미지를 불러오지 못했어요.")}
        </p>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element -- signed storage URL of my own result
        <img
          src={src!} alt={item.character_name}
          onLoad={() => setState("loaded")} onError={() => setState("failed")}
          className="block h-auto max-h-[56dvh] w-full object-contain md:h-full md:max-h-none"
        />
      )}
    </div>
  );
}

type Props = {
  item: GalleryItem;
  onClose: () => void;
  onTitleSaved: (title: string | null) => void;
  visibilitySaving: boolean;
  onVisibility: (visibility: Visibility) => void;
  onGenre: (genre: GenreId) => void;
  downloading: boolean;
  onDownload: () => void;
};

/**
 * 내 작품 상세 (one window). Header with close, then picture and info side by side on wide
 * screens, one scrolling column on phones. Saving is done by the page; this only lays out.
 */
export function ResultDetailDialog({ item, onClose, onTitleSaved, visibilitySaving, onVisibility, onGenre, downloading, onDownload }: Props) {
  const t = useT();
  const dialog = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useDialogFocus(dialog, true);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previous; };
  }, []);

  const created = new Date(item.created_at);
  const meta = [
    item.title ? item.character_name : null,
    `${providerLabel(item.provider)} (${item.model})`,
    Number.isNaN(created.getTime()) ? null : created.toLocaleDateString(t.tag),
  ].filter(Boolean).join(" · ");

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[var(--foreground)]/60 sm:items-center sm:p-6"
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <div
        ref={dialog} role="dialog" aria-modal="true" aria-labelledby={titleId}
        className="flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-xl bg-[var(--background)] text-left shadow-xl sm:max-h-[calc(100dvh-3rem)] sm:max-w-xl sm:rounded-xl md:h-[min(46rem,calc(100dvh-3rem))] md:max-w-5xl"
      >
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-[var(--border)] py-3 ps-5 pe-3">
          <div className="min-w-0 space-y-1 pt-1">
            <h2 id={titleId} className="line-clamp-2 break-words text-lg font-semibold leading-snug tracking-tight">{item.title || item.character_name}</h2>
            <p className="truncate text-xs text-[var(--muted)]">{t(meta)}</p>
          </div>
          <Button type="button" variant="ghost" size="icon" aria-label={t("닫기")} onClick={onClose} className="h-10 w-10 shrink-0 text-[var(--muted)] hover:text-[var(--foreground)]">
            <X aria-hidden="true" />
          </Button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain md:grid md:grid-cols-[minmax(0,1fr)_22rem] md:grid-rows-[minmax(0,1fr)] md:overflow-hidden">
          <ResultPicture key={item.id} item={item} />

          <div className="divide-y divide-[var(--border)] md:min-h-0 md:overflow-y-auto md:overscroll-contain md:border-l md:border-[var(--border)]">
            <div className="flex flex-col gap-2 p-5 text-sm">
              {/* Opens the workshop with this work's scene (QA-12); the stored work is only read. */}
              <Link href={`/workshop?resume=${item.id}`} className={cn(buttonVariants({ size: "lg" }), "w-full ps-3 pe-4")}>
                <PencilRuler aria-hidden="true" />
                {t("작업실에서 이어하기")}
              </Link>
              <Button type="button" variant="secondary" size="lg" disabled={downloading} onClick={onDownload} className="w-full ps-3 pe-4">
                <Download aria-hidden="true" />
                {downloading ? t("내려받는 중…") : t("원본 내려받기")}
              </Button>
              <div className="flex min-w-0 items-center justify-between gap-3 pt-1 text-xs">
                <span className="min-w-0 truncate text-[var(--muted)]">{t("캐릭터")} <span className="text-[var(--foreground)]">{item.character_name}</span></span>
                <Link href={`/characters/${item.character_id}`} className="shrink-0 text-[var(--accent)] hover:underline">{t("캐릭터 보기 →")}</Link>
              </div>
            </div>
            {item.title !== undefined && (
              <ResultTitleForm key={item.id} id={item.id} title={item.title} onSaved={onTitleSaved} className={SECTION} />
            )}
            {item.extra_prompt?.trim() && <ExtraPrompt key={`prompt-${item.id}`} prompt={item.extra_prompt.trim()} className={SECTION} />}
            {/* Renders nothing when the result cannot be rated, so its divider goes too. */}
            <GenerationFeedback key={`feedback-${item.id}`} id={item.id} variant="panel" className={SECTION} />
            <ResultVisibility item={item} saving={visibilitySaving} onChange={onVisibility} onGenre={onGenre} />
          </div>
        </div>
      </div>
    </div>
  );
}
