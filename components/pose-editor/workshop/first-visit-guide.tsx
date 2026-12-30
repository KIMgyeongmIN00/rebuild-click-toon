"use client";

import { useT } from "@/lib/i18n/client";
import { useEffect, useLayoutEffect, useState } from "react";
import { Button } from "@/components/ui/button";

const KEY = "clicktoon:workshop-guide-seen";
/** In order. `target` is found in the page; a step whose target is not on screen is skipped. */
const STEPS = [
  { target: "[data-gizmo-bar]", title: "인형을 움직여 보세요", text: "몸의 점을 끌면 자세가 바뀌어요." },
  { target: "#workshop-tab-character", title: "캐릭터를 골라요", text: "고른 캐릭터가 이 자세로 그려져요." },
  { target: "[data-generate-button]", title: "준비되면 눌러요", text: "그림 1장을 만들 때마다 1회를 써요." },
] as const;
const WIDTH = 256;
const HEIGHT = 128;

const targetOf = (step: number) => {
  const node = document.querySelector(STEPS[step].target);
  const box = node?.getBoundingClientRect();
  return node && box && box.width > 0 ? { node, box } : null;
};

/**
 * Three small notes on the first workshop visit, one at a time. They never block the page, and are
 * remembered as seen once shown to the end or closed. `ready`: nothing else is asking for attention.
 */
export function FirstVisitGuide({ ready }: { ready: boolean }) {
  const t = useT();
  const [step, setStep] = useState<number | null>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);

  useEffect(() => {
    if (!ready || step !== null) return;
    try { if (localStorage.getItem(KEY) === "1") return; } catch { return; }
    // The mannequin and its bar come after the page itself.
    const timer = window.setInterval(() => { if (targetOf(0)) { window.clearInterval(timer); setStep(0); } }, 500);
    return () => window.clearInterval(timer);
  }, [ready, step]);

  useLayoutEffect(() => {
    if (step === null || step >= STEPS.length) return;
    // Phones: the panel is below the canvas.
    if (step > 0) targetOf(step)?.node.scrollIntoView({ block: "nearest" });
    const put = () => {
      const box = targetOf(step)?.box;
      if (!box) { setPlace(null); return; }
      const left = Math.max(12, Math.min(window.innerWidth - WIDTH - 12, box.left + box.width / 2 - WIDTH / 2));
      const top = box.top - HEIGHT - 12 > 12 ? box.top - HEIGHT - 12 : box.bottom + 12;
      setPlace({ left, top });
    };
    put();
    window.addEventListener("resize", put);
    window.addEventListener("scroll", put, true);
    return () => { window.removeEventListener("resize", put); window.removeEventListener("scroll", put, true); };
  }, [step]);

  const finish = () => {
    setStep(STEPS.length);
    try { localStorage.setItem(KEY, "1"); } catch { /* shown again next visit */ }
  };
  if (!ready || step === null || step >= STEPS.length || !place) return null;
  const last = step === STEPS.length - 1;
  return (
    <section aria-label={t("작업실 안내")} role="status" data-first-visit-guide={step + 1}
      className="fixed z-30 flex flex-col justify-between rounded-lg border border-[var(--accent)] bg-[var(--surface)] p-3 text-sm shadow-lg"
      style={{ left: place.left, top: place.top, width: WIDTH, height: HEIGHT }}>
      <div>
        <p className="font-semibold">{t(STEPS[step].title)}</p>
        <p className="mt-1 text-xs text-[var(--muted)]">{t(STEPS[step].text)}</p>
      </div>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs tabular-nums text-[var(--muted)]">{step + 1} / {STEPS.length}</span>
        <span className="flex gap-1">
          {!last && <Button variant="ghost" type="button" onClick={finish} className="h-10 px-3 text-xs">{t("그만 보기")}</Button>}
          <Button variant="secondary" type="button" onClick={() => last ? finish() : setStep(step + 1)} className="h-10 px-4 text-xs">{last ? t("알겠어요") : t("다음")}</Button>
        </span>
      </div>
    </section>
  );
}
