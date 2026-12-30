"use client";

import { useT } from "@/lib/i18n/client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "@/lib/ui/toast";
import { ThumbsDown, ThumbsUp, X } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/data/queries";
import { FRIENDLY, serverMessage } from "@/lib/ui/friendly-error";
import { BAD_REASONS, RATING_LABELS, REASON_LABELS, RESULT_RATINGS, nextRating, type BadReason, type FeedbackSurface, type ResultRating } from "@/lib/ui/result-feedback";
import { Button } from "@/components/ui/button";
import { ChoiceButton } from "@/components/ui/choice-button";

// Result feedback (마음에 들어요 / 아쉬워요). Optional and never in the way: a choice saves at
// once, pressing it again cancels, and a failure only puts the previous choice back. Only the
// rating, its reason and the place are sent; what retrieval fed the result is the server's own
// record (bootstrap/0021, 0033).

const ICONS: Record<ResultRating, typeof ThumbsUp> = { good: ThumbsUp, bad: ThumbsDown };

type ChoiceProps = { rating: ResultRating | null; onChoose: (rating: ResultRating) => void };

/** Default look: an outlined card on a popup background. A host that draws its own dividers passes its own class. */
const PANEL_CARD = "space-y-2 rounded-lg border border-[var(--border)] bg-[var(--background)] p-3 text-sm";

/** Two toggle buttons; the pressed one uses the shared selected look (DESIGN.md). */
function PanelChoice({ rating, onChoose, question, hint, className = PANEL_CARD, children }: ChoiceProps & { question: string; hint?: string; className?: string; children?: ReactNode }) {
  const t = useT();
  return (
    <section aria-label={t("결과 평가")} className={className}>
      <p className="font-semibold">{t(question)}</p>
      <div role="group" aria-label={t(question)} className="flex flex-wrap gap-2">
        {RESULT_RATINGS.map((value) => {
          const Icon = ICONS[value];
          const pressed = rating === value;
          return (
            <ChoiceButton look="cell" selected={pressed} key={value} type="button" aria-pressed={pressed} onClick={() => onChoose(value)}
              className="h-10 gap-2 ps-3 pe-4">
              <Icon size={16} aria-hidden="true" />
              {t(RATING_LABELS[value])}
            </ChoiceButton>
          );
        })}
      </div>
      {hint && <p className="text-xs text-[var(--muted)]">{t(hint)}</p>}
      {children}
    </section>
  );
}

/** Icon buttons for the workshop's result toolbar, styled like its other buttons. */
function ToolbarChoice({ rating, onChoose, tip }: ChoiceProps & { tip: (label: string, child: ReactNode) => ReactNode }) {
  const t = useT();
  return (
    <div role="group" aria-label={t("이 결과가 마음에 드세요?")} className="flex items-center gap-2">
      <span aria-hidden="true" className="h-6 w-px bg-[var(--surface)]/70" />
      {RESULT_RATINGS.map((value) => {
        const Icon = ICONS[value];
        const pressed = rating === value;
        return <span key={value}>{tip(pressed ? t("{0} (다시 누르면 취소)", t(RATING_LABELS[value])) : t(RATING_LABELS[value]), (
          <Button variant="float" size="iconLg" type="button" aria-pressed={pressed} aria-label={t(RATING_LABELS[value])} onClick={() => onChoose(value)}
            className={pressed ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)] ring-2 ring-[var(--surface)] hover:bg-[var(--accent)]" : ""}>
            <Icon size={17} aria-hidden="true" />
          </Button>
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

type GenerationFeedbackData = {
  available: boolean;
  rating: ResultRating | null;
  reason: BadReason | null;
  /** Set on this screen only: "bad" was just pressed, so the workshop asks for a reason. */
  asking?: boolean;
};

const parseRating = (value: unknown): ResultRating | null => value === "good" || value === "bad" ? value : null;
const parseReason = (value: unknown): BadReason | null => BAD_REASONS.find((reason) => reason === value) ?? null;

/** My rating of one of my pose results; every place that shows it shares one cached value. */
function useGenerationFeedback(id: string, surface: FeedbackSurface) {
  const client = useQueryClient();
  const key = queryKeys.generationFeedback(id);
  const latest = useRef(0);
  const { data } = useQuery({
    queryKey: key,
    queryFn: async (): Promise<GenerationFeedbackData> => {
      const response = await fetch(`/api/generations/${id}/feedback`, { cache: "no-store" });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error("feedback unavailable");
      return { available: body?.available === true, rating: parseRating(body?.rating), reason: parseReason(body?.reason) };
    },
    staleTime: 60_000,
    retry: false,
  });
  const show = (next: Partial<GenerationFeedbackData>) =>
    client.setQueryData<GenerationFeedbackData>(key, (current) => current && { ...current, ...next });
  /** Shows the choice at once and puts the previous one back when it could not be saved. */
  async function save(rating: ResultRating | null, reason: BadReason | null, from: FeedbackSurface = surface): Promise<boolean> {
    if (!data) return false;
    const request = ++latest.current;
    show({ rating, reason, asking: rating === "bad" && !reason });
    try {
      const response = await fetch(`/api/generations/${id}/feedback`, {
        method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ rating, reason, surface: from }), keepalive: true,
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw Object.assign(new Error("feedback"), { status: response.status, body });
      if (request === latest.current) show({ rating: parseRating(body?.rating), reason: parseReason(body?.reason) });
      return true;
    } catch (error) {
      if (request !== latest.current) return false;
      show({ rating: data.rating, reason: data.reason, asking: false });
      const failed = error as { status?: number; body?: unknown };
      toast.error(serverMessage(failed.status ?? 0, failed.body, FRIENDLY.feedbackSave));
      return false;
    }
  }
  return {
    available: data?.available === true, rating: data?.rating ?? null, reason: data?.reason ?? null, asking: data?.asking === true,
    press: (pressed: ResultRating, from?: FeedbackSurface) => save(nextRating(data?.rating ?? null, pressed), null, from),
    sendReason: (reason: BadReason, from?: FeedbackSurface) => save("bad", reason, from),
    stopAsking: () => show({ asking: false }),
  };
}

/** Pick one reason, then send it. */
function ReasonForm({ saved, onSend }: { saved: BadReason | null; onSend: (reason: BadReason) => void }) {
  const t = useT();
  const [picked, setPicked] = useState<BadReason | null>(saved);
  return (
    <div className="space-y-2">
      <div role="radiogroup" aria-label={t("아쉬운 이유")} className="flex flex-wrap gap-2">
        {BAD_REASONS.map((reason) => (
          <ChoiceButton look="chip" selected={picked === reason} key={reason} type="button" role="radio" aria-checked={picked === reason}
            onClick={() => setPicked(reason)} className="min-h-10 px-3 text-xs">
            {t(REASON_LABELS[reason])}
          </ChoiceButton>
        ))}
      </div>
      <Button variant="secondary" type="button" className="h-10 w-full" disabled={!picked || picked === saved} onClick={() => { if (picked) onSend(picked); }}>
        {saved && picked === saved ? t("보냈어요") : t("보내기")}
      </Button>
    </div>
  );
}

/**
 * My rating of one of my pose results. Hidden until the server says it can be rated
 * (not concept art, demo or unfinished, and bootstrap/0021 applied) and on any error.
 */
export function GenerationFeedback({ id, variant, className, tip = (_label, child) => child }: {
  id: string;
  variant: "panel" | "toolbar";
  /** Panel only: replaces the card look (e.g. a section inside a divided column). */
  className?: string;
  tip?: (label: string, child: ReactNode) => ReactNode;
}) {
  const t = useT();
  const feedback = useGenerationFeedback(id, variant === "panel" ? "works" : "toolbar");
  if (!feedback.available) return null;
  if (variant === "toolbar") return <ToolbarChoice rating={feedback.rating} onChoose={(rating) => void feedback.press(rating)} tip={tip} />;
  return (
    <PanelChoice rating={feedback.rating} onChoose={(rating) => void feedback.press(rating)} question={t("이 결과가 마음에 드세요?")}
      hint={t("AI 결과를 더 좋게 만드는 데 참고해요. 다시 누르면 취소돼요.")} className={className}>
      {feedback.rating === "bad" && <div className="space-y-2 pt-1">
        <p className="text-xs font-semibold">{t("어떤 점이 아쉬웠나요?")}</p>
        <ReasonForm key={feedback.reason ?? "none"} saved={feedback.reason} onSend={(reason) => void feedback.sendReason(reason)} />
      </div>}
    </PanelChoice>
  );
}

/**
 * The workshop's small question beside a fresh result. It never blocks: about one picture in three
 * asks for a rating (the server decides, once per picture), and 아쉬워요, pressed here or in the
 * toolbar, asks for a reason. Closing it keeps the rating.
 */
export function ResultRatingPopup({ id }: { id: string }) {
  const t = useT();
  const feedback = useGenerationFeedback(id, "toolbar");
  const offer = useQuery({
    queryKey: queryKeys.feedbackOffer(id),
    queryFn: async () => {
      const response = await fetch(`/api/generations/${id}/feedback`, { method: "POST" });
      return response.ok && (await response.json().catch(() => null))?.ask === true;
    },
    staleTime: Infinity, gcTime: Infinity, retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false,
  });
  const [closed, setClosed] = useState(false);
  const [thanks, setThanks] = useState(false);
  const asked = offer.data === true;
  const step = thanks ? "thanks" : feedback.asking ? "reason" : asked && !closed && !feedback.rating ? "ask" : null;
  const close = () => { setClosed(true); setThanks(false); feedback.stopAsking(); };
  const closeRef = useRef(close);
  useEffect(() => { closeRef.current = close; });
  useEffect(() => {
    if (!step) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape" && !event.defaultPrevented) closeRef.current(); };
    window.addEventListener("keydown", onKey);
    const timer = step === "thanks" ? setTimeout(() => closeRef.current(), 2500) : undefined;
    return () => { window.removeEventListener("keydown", onKey); clearTimeout(timer); };
  }, [step]);
  if (!feedback.available || !step) return null;
  const from: FeedbackSurface = asked ? "popup" : "toolbar";
  return (
    <section data-result-ui data-rating-popup={step} aria-label={t("결과 평가")} role="status"
      className="pointer-events-auto absolute inset-x-3 bottom-20 z-20 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3 text-sm text-[var(--foreground)] shadow-lg sm:left-auto sm:right-4 sm:w-60 @[52rem]:bottom-4">
      {step === "thanks" ? <p className="py-1 font-semibold">{t("의견을 보냈어요. 고마워요!")}</p> : <>
        <div className="mb-2 flex items-center justify-between gap-2">
          <p className="font-semibold">{step === "ask" ? t("이 그림이 마음에 드세요?") : t("어떤 점이 아쉬웠나요?")}</p>
          <Button variant="ghost" size="icon" type="button" aria-label={t("평가 창 닫기")} onClick={close} className="-my-1 -mr-1 shrink-0"><X size={16} aria-hidden="true" /></Button>
        </div>
        {step === "ask" ? (
          <div className="grid grid-cols-2 gap-2">
            {RESULT_RATINGS.map((value) => {
              const Icon = ICONS[value];
              return <Button variant="outline" key={value} type="button" className="h-10 px-2 text-xs" onClick={() => { setClosed(true); void feedback.press(value, "popup"); }}>
                <Icon size={16} aria-hidden="true" />{t(RATING_LABELS[value])}
              </Button>;
            })}
          </div>
        ) : <ReasonForm saved={null} onSend={(reason) => { void feedback.sendReason(reason, from).then((saved) => { if (saved) setThanks(true); }); }} />}
      </>}
    </section>
  );
}

/** The photo analysis popup. `feedbackId` is absent when the server kept no record. */
export function PhotoPoseFeedback({ feedbackId }: { feedbackId: string | null | undefined }) {
  const t = useT();
  const [rating, setRating] = useState<ResultRating | null>(null);
  const choose = useRatingWriter(feedbackId ? `/api/reference-pose/${feedbackId}/feedback` : null, rating, setRating);
  if (!feedbackId) return null;
  return <PanelChoice rating={rating} onChoose={choose} question={t("이미지의 자세를 잘 가져왔나요?")} />;
}
