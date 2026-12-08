"use client";

import { useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { ThumbsDown, ThumbsUp } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/data/queries";
import { FRIENDLY, serverMessage } from "@/lib/ui/friendly-error";
import { RATING_LABELS, RESULT_RATINGS, nextRating, type ResultRating } from "@/lib/ui/result-feedback";

// Result feedback (마음에 들어요 / 아쉬워요). Optional and never in the way: a choice saves at
// once, pressing it again cancels, and a failure only puts the previous choice back. Only the
// rating is sent; what retrieval fed the result is the server's own record (bootstrap/0021).

const ICONS: Record<ResultRating, typeof ThumbsUp> = { good: ThumbsUp, bad: ThumbsDown };

type ChoiceProps = { rating: ResultRating | null; onChoose: (rating: ResultRating) => void };

/** Default look: an outlined card on a popup background. A host that draws its own dividers passes its own class. */
const PANEL_CARD = "space-y-2 rounded-lg border border-[var(--border)] bg-[var(--background)] p-3 text-sm";

/** Two toggle buttons; the pressed one uses the shared selected look (DESIGN.md). */
function PanelChoice({ rating, onChoose, question, hint, className = PANEL_CARD }: ChoiceProps & { question: string; hint?: string; className?: string }) {
  return (
    <section aria-label="결과 평가" className={className}>
      <p className="font-semibold">{question}</p>
      <div role="group" aria-label={question} className="flex flex-wrap gap-2">
        {RESULT_RATINGS.map((value) => {
          const Icon = ICONS[value];
          const pressed = rating === value;
          return (
            <button key={value} type="button" aria-pressed={pressed} onClick={() => onChoose(value)}
              className={`inline-flex h-10 items-center gap-2 rounded-md border ps-3 pe-4 text-xs transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50 ${pressed
                ? "border-[var(--accent)] bg-[var(--accent)]/10 font-semibold text-[var(--accent)] ring-1 ring-[var(--accent)]"
                : "border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-2)]"}`}>
              <Icon size={16} aria-hidden="true" />
              {RATING_LABELS[value]}
            </button>
          );
        })}
      </div>
      {hint && <p className="text-xs text-[var(--muted)]">{hint}</p>}
    </section>
  );
}

/** Icon buttons for the workshop's result toolbar, styled like its other buttons. */
function ToolbarChoice({ rating, onChoose, buttonClass, tip }: ChoiceProps & { buttonClass: string; tip: (label: string, child: ReactNode) => ReactNode }) {
  return (
    <div role="group" aria-label="이 결과가 마음에 드세요?" className="flex items-center gap-2">
      <span aria-hidden="true" className="h-6 w-px bg-white/70" />
      {RESULT_RATINGS.map((value) => {
        const Icon = ICONS[value];
        const pressed = rating === value;
        return <span key={value}>{tip(pressed ? `${RATING_LABELS[value]} (다시 누르면 취소)` : RATING_LABELS[value], (
          <button type="button" aria-pressed={pressed} aria-label={RATING_LABELS[value]} onClick={() => onChoose(value)}
            className={`${buttonClass} ${pressed ? "!border-[var(--accent)] !bg-[var(--accent)] !text-[var(--accent-fg)] ring-2 ring-white" : ""}`}>
            <Icon size={17} aria-hidden="true" />
          </button>
        ))}</span>;
      })}
    </div>
  );
}

/** Saves one choice at a time; only the latest press decides what is shown. */
function useRatingWriter(url: string | null, current: ResultRating | null, show: (rating: ResultRating | null) => void) {
  const latest = useRef(0);
  return (pressed: ResultRating) => {
    if (!url) return;
    const previous = current;
    const next = nextRating(current, pressed);
    const request = ++latest.current;
    show(next);
    void fetch(url, {
      method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ rating: next }),
      // The photo popup may close right after a press; the request still goes out.
      keepalive: true,
    }).then(async (response) => {
      const body = await response.json().catch(() => null);
      if (!response.ok) throw Object.assign(new Error("feedback"), { status: response.status, body });
      if (request === latest.current) show(body?.rating === "good" || body?.rating === "bad" ? body.rating : null);
    }).catch((error: { status?: number; body?: unknown }) => {
      if (request !== latest.current) return;
      show(previous);
      toast.error(serverMessage(error.status ?? 0, error.body, FRIENDLY.feedbackSave));
    });
  };
}

type GenerationFeedbackData = { available: boolean; rating: ResultRating | null };

/**
 * My rating of one of my pose results. Hidden until the server says it can be rated
 * (not concept art, demo or unfinished, and bootstrap/0021 applied) and on any error.
 */
export function GenerationFeedback({ id, variant, className, buttonClass = "", tip = (_label, child) => child }: {
  id: string;
  variant: "panel" | "toolbar";
  /** Panel only: replaces the card look (e.g. a section inside a divided column). */
  className?: string;
  buttonClass?: string;
  tip?: (label: string, child: ReactNode) => ReactNode;
}) {
  const client = useQueryClient();
  const key = queryKeys.generationFeedback(id);
  const query = useQuery({
    queryKey: key,
    queryFn: async (): Promise<GenerationFeedbackData> => {
      const response = await fetch(`/api/generations/${id}/feedback`, { cache: "no-store" });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error("feedback unavailable");
      return { available: body?.available === true, rating: body?.rating === "good" || body?.rating === "bad" ? body.rating : null };
    },
    staleTime: 60_000,
    retry: false,
  });
  const rating = query.data?.rating ?? null;
  const choose = useRatingWriter(`/api/generations/${id}/feedback`, rating,
    (next) => client.setQueryData<GenerationFeedbackData>(key, (data) => data && { ...data, rating: next }));
  if (!query.data?.available) return null;
  return variant === "panel"
    ? <PanelChoice rating={rating} onChoose={choose} question="이 결과가 마음에 드세요?" hint="AI 결과를 더 좋게 만드는 데 참고해요. 다시 누르면 취소돼요." className={className} />
    : <ToolbarChoice rating={rating} onChoose={choose} buttonClass={buttonClass} tip={tip} />;
}

/** The photo analysis popup. `feedbackId` is absent when the server kept no record. */
export function PhotoPoseFeedback({ feedbackId }: { feedbackId: string | null | undefined }) {
  const [rating, setRating] = useState<ResultRating | null>(null);
  const choose = useRatingWriter(feedbackId ? `/api/reference-pose/${feedbackId}/feedback` : null, rating, setRating);
  if (!feedbackId) return null;
  return <PanelChoice rating={rating} onChoose={choose} question="이미지의 자세를 잘 가져왔나요?" />;
}
