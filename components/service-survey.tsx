"use client";

import { useT } from "@/lib/i18n/client";
import { useEffect, useId, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { toast } from "@/lib/ui/toast";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ChoiceButton } from "@/components/ui/choice-button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useGeneration } from "@/components/generation-provider";
import { readConsent } from "@/lib/analytics/consent";
import { sessionQuery } from "@/lib/data/queries";
import { FRIENDLY, serverMessage } from "@/lib/ui/friendly-error";
import {
  OPEN_SURVEY_EVENT, SATISFIED_SCORE, SURVEY_OPINION_MAX, SURVEY_OTHER_MAX, SURVEY_REASONS, SURVEY_REASON_LABELS, SURVEY_SCORES,
  type SurveyBody, type SurveyFrom, type SurveyReason,
} from "@/lib/ui/service-survey";

/** Long enough to have started looking at the home. */
const ASK_AFTER_MS = 3000;
const THANKS_MS = 2500;
/** One question to the server per page load is enough. */
let askedServer = false;

/**
 * The satisfaction survey card (기능 추가 3): lower right, never blocking. It opens by itself only on the
 * home, when the server says so and nothing else is going on, or any time from "의견 보내기".
 */
export function ServiceSurvey() {
  const pathname = usePathname();
  const signedIn = !!useQuery(sessionQuery).data;
  const { active } = useGeneration();
  const [from, setFrom] = useState<SurveyFrom | null>(null);

  useEffect(() => {
    const open = () => setFrom("menu");
    window.addEventListener(OPEN_SURVEY_EVENT, open);
    return () => window.removeEventListener(OPEN_SURVEY_EVENT, open);
  }, []);

  useEffect(() => {
    if (!signedIn || pathname !== "/" || active || askedServer) return;
    const timer = setTimeout(() => {
      // The cookie notice and any open window come first; the next visit to the home asks again.
      if (!readConsent() || document.querySelector('[aria-modal="true"]')) return;
      askedServer = true;
      void fetch("/api/survey", { method: "POST" }).then((response) => response.ok ? response.json() : null)
        .then((body) => { if (body?.ask === true) setFrom((current) => current ?? "home"); }).catch(() => undefined);
    }, ASK_AFTER_MS);
    return () => clearTimeout(timer);
  }, [signedIn, pathname, active]);

  // The card that opened by itself belongs to the home and steps aside for a picture being made.
  if (!from || !signedIn || (from === "home" && (pathname !== "/" || active))) return null;
  return <SurveyCard key={from} from={from} onDone={() => setFrom(null)} />;
}

function SurveyCard({ from, onDone }: { from: SurveyFrom; onDone: () => void }) {
  const t = useT();
  const id = useId();
  const [score, setScore] = useState<number | null>(null);
  const [reasons, setReasons] = useState<SurveyReason[]>([]);
  const [other, setOther] = useState("");
  const [opinion, setOpinion] = useState("");
  const [sending, setSending] = useState(false);
  const [thanked, setThanked] = useState(false);
  const root = useRef<HTMLElement>(null);
  const satisfied = score !== null && score >= SATISFIED_SCORE;
  const form = score !== null && (!satisfied || from === "menu");

  useEffect(() => { if (from === "menu") root.current?.querySelector<HTMLElement>("[role=radio]")?.focus(); }, [from]);
  useEffect(() => {
    if (!thanked) return;
    const timer = setTimeout(onDone, THANKS_MS);
    return () => clearTimeout(timer);
  }, [thanked, onDone]);

  async function send(value: number) {
    if (sending) return;
    setSending(true);
    const body: SurveyBody = {
      from, score: value, reasons: value >= SATISFIED_SCORE ? [] : reasons, other: reasons.includes("other") ? other : "", opinion,
      device: window.matchMedia("(max-width: 639px)").matches ? "mobile" : "pc",
    };
    const response = await fetch("/api/survey", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    setSending(false);
    if (response?.ok) { setThanked(true); return; }
    toast.error(serverMessage(response?.status ?? 0, await response?.json().catch(() => null), FRIENDLY.surveySave));
  }
  function choose(value: number) {
    setScore(value);
    if (value >= SATISFIED_SCORE && from === "home") void send(value);
  }
  function close() {
    if (from === "home" && !thanked) void fetch("/api/survey", { method: "DELETE", keepalive: true }).catch(() => undefined);
    onDone();
  }

  return (
    <section ref={root} aria-labelledby={`${id}-title`} data-survey={from} onKeyDown={(event) => { if (event.key === "Escape") close(); }}
      className="fixed bottom-4 left-4 right-4 z-40 max-h-[80dvh] space-y-3 overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--background)] p-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-sm shadow-xl sm:left-auto sm:w-96">
      {thanked ? <p role="status" className="py-2 text-center font-semibold">{t("고마워요. 더 좋게 만드는 데 쓸게요.")}</p> : <>
        <div className="flex items-start justify-between gap-2">
          <h2 id={`${id}-title`} className="pt-2 font-semibold">{t("클릭툰, 얼마나 만족하세요?")}</h2>
          <Button variant="ghost" size="icon" type="button" onClick={close} aria-label={t("닫기")} className="-mr-2 shrink-0 text-[var(--muted)]"><X size={16} aria-hidden="true" /></Button>
        </div>
        <div className="space-y-1">
          <div role="radiogroup" aria-labelledby={`${id}-title`} className="grid grid-cols-5 gap-2">
            {SURVEY_SCORES.map((value) => (
              <ChoiceButton look="cell" selected={score === value} key={value} type="button" role="radio" aria-checked={score === value} aria-label={t("{0}점", value)} disabled={sending} onClick={() => choose(value)} className="h-10 justify-center">{value}</ChoiceButton>
            ))}
          </div>
          <div aria-hidden="true" className="flex justify-between text-xs text-[var(--muted)]"><span>{t("아쉬워요")}</span><span>{t("아주 좋아요")}</span></div>
        </div>
        {form && <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); void send(score!); }}>
          {!satisfied && <fieldset className="space-y-2">
            <legend className="pb-2 text-xs font-semibold">{t("어떤 점이 아쉬웠나요?")} <span className="font-normal text-[var(--muted)]">{t("여러 개 고를 수 있어요")}</span></legend>
            <div className="flex flex-wrap gap-2">
              {SURVEY_REASONS.map((reason) => {
                const on = reasons.includes(reason);
                return <ChoiceButton look="chip" selected={on} key={reason} type="button" aria-pressed={on} onClick={() => setReasons(on ? reasons.filter((item) => item !== reason) : [...reasons, reason])}>{t(SURVEY_REASON_LABELS[reason])}</ChoiceButton>;
              })}
            </div>
            {reasons.includes("other") && <Input value={other} onChange={(event) => setOther(event.target.value)} maxLength={SURVEY_OTHER_MAX} aria-label={t("기타 이유")} placeholder={t("어떤 점인지 적어 주세요")} />}
          </fieldset>}
          <Textarea value={opinion} onChange={(event) => setOpinion(event.target.value)} maxLength={SURVEY_OPINION_MAX} rows={2} aria-label={t("의견 (선택)")} placeholder={t("한 줄 의견 (선택)")} />
          <Button type="submit" disabled={sending} className="h-10 w-full">{sending ? t("보내는 중…") : t("보내기")}</Button>
        </form>}
        {from === "home" && <Button variant="link" size="text" type="button" onClick={close} className="min-h-10 w-full text-[var(--muted)]">{t("나중에 할게요")}</Button>}
      </>}
    </section>
  );
}
