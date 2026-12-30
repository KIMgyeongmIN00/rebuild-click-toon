"use client";

import { useT } from "@/lib/i18n/client";
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { Button } from "@/components/ui/button";

/**
 * Round icon button for the canvas toolbar: the label shows as a bubble on
 * hover or focus instead of text. `strong` is the emphasized (black) button. On touch
 * screens an invisible ring widens the 36px button to a 44px target.
 */
export const ToolbarButton = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { label: string; icon: ReactNode; strong?: boolean }>(
  function ToolbarButton({ label, icon, strong = false, className = "", ...props }, ref) {
  const t = useT();
    return (
      <span className="group relative inline-flex">
        <Button variant="float" size="icon" ref={ref} type="button" aria-label={t(label)} {...props}
          className={`${strong ? "border-[var(--foreground)] bg-[var(--foreground)] text-[var(--on-dark)] hover:bg-[var(--foreground)]/90" : ""} ${className}`}>
          {icon}
        </Button>
        <span role="tooltip" className="pointer-events-none absolute left-1/2 top-full z-20 mt-1 -translate-x-1/2 whitespace-nowrap rounded-md bg-[var(--foreground)] px-2 py-1 text-[11px] text-[var(--on-dark)] opacity-0 shadow transition group-hover:opacity-100 group-focus-within:opacity-100">{t(label)}</span>
      </span>
    );
  },
);
