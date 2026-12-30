"use client";

import { useT } from "@/lib/i18n/client";
import type { Translate } from "@/lib/i18n/translate";
import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown, ChevronUp, Copy } from "lucide-react";
import { toast } from "@/lib/ui/toast";
import { Button } from "@/components/ui/button";
import { FRIENDLY } from "@/lib/ui/friendly-error";
import { cn } from "@/lib/utils";

/** Lines shown while folded. Keep `line-clamp-4` below in step. */
const FOLDED_LINES = 4;

async function copyPrompt(t: Translate, prompt: string) {
  try {
    await navigator.clipboard.writeText(prompt);
    toast.success(t("복사 완료"), { duration: 2000, position: "bottom-center" });
  } catch {
    toast.error(FRIENDLY.copyFailed);
  }
}

/**
 * 추가 지시 (프롬프트) of one work, folded to four lines. Shared by the feed detail and
 * 내 작품 상세. Always starts folded: mount with a key per work. Copy takes the whole
 * text even while folded. A text that fits has no fade and no arrow.
 */
export function ExtraPrompt({ prompt, className, headingClassName }: { prompt: string; className?: string; headingClassName?: string }) {
  const t = useT();
  const id = useId();
  const text = useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);

  // The line count depends on the column width, so measure again when it changes.
  // scrollHeight is the full text height whether folded or not.
  useEffect(() => {
    const element = text.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      const line = parseFloat(getComputedStyle(element).lineHeight);
      setLong(element.scrollHeight > line * FOLDED_LINES + 1);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [prompt]);

  const toggle = () => setOpen((value) => !value);
  const folded = long && !open;
  const Arrow = open ? ChevronUp : ChevronDown;

  return (
    <section aria-labelledby={`${id}-heading`} className={cn("space-y-2", className)}>
      <div className="flex items-center justify-between gap-2">
        <h3 id={`${id}-heading`} className={cn("font-semibold", headingClassName)}>{t("추가 지시 (프롬프트)")}</h3>
        {/* The negative margin keeps the 40px touch target from making the heading row taller. */}
        <Button variant="ghost" size="iconLg" type="button" aria-label={t("추가 지시 복사")} onClick={() => void copyPrompt(t, prompt)} className="-my-3 -me-3 shrink-0 text-[var(--muted)]">
          <Copy aria-hidden="true" />
        </Button>
      </div>
      {/* The arrow button is the control; pressing anywhere in the box is a shortcut for it.
          Finishing a text selection is not a press. */}
      <div className={cn("rounded-lg bg-[var(--surface-2)] pt-3", long ? "cursor-pointer" : "pb-3")}
        onClick={long ? () => { if (!window.getSelection()?.toString()) toggle(); } : undefined}>
        <p ref={text} id={`${id}-text`}
          className={cn("mx-3 whitespace-pre-wrap break-words text-sm", !open && "line-clamp-4",
            folded && "[mask-image:linear-gradient(to_bottom,var(--foreground)_50%,transparent)]")}>
          {prompt}
        </p>
        {long && (
          <Button variant="plain" type="button" aria-expanded={open} aria-controls={`${id}-text`} aria-label={open ? t("추가 지시 접기") : t("추가 지시 펼치기")}
            onClick={(event) => { event.stopPropagation(); toggle(); }}
            className="flex h-10 w-full items-center justify-center rounded-lg text-[var(--foreground)]">
            <Arrow size={16} aria-hidden="true" />
          </Button>
        )}
      </div>
    </section>
  );
}
