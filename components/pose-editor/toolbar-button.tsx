"use client";

import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";

/**
 * Round icon button for the canvas toolbar: the label shows as a bubble on
 * hover or focus instead of text. `strong` is the emphasized (black) button. On touch
 * screens an invisible ring widens the 36px button to a 44px target.
 */
export const ToolbarButton = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { label: string; icon: ReactNode; strong?: boolean }>(
  function ToolbarButton({ label, icon, strong = false, className = "", ...props }, ref) {
    return (
      <span className="group relative inline-flex">
        <button ref={ref} type="button" aria-label={label} {...props}
          className={`relative flex h-9 w-9 items-center justify-center rounded-full border shadow-sm backdrop-blur-sm transition after:absolute after:-inset-1 after:rounded-full after:content-[''] pointer-fine:after:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#756487] disabled:opacity-40 ${strong ? "border-[#1a1523] bg-[#1a1523] text-white hover:bg-[#2b2533]" : "border-white/80 bg-white/90 text-[#403a43] hover:bg-white"} ${className}`}>
          {icon}
        </button>
        <span role="tooltip" className="pointer-events-none absolute left-1/2 top-full z-20 mt-1 -translate-x-1/2 whitespace-nowrap rounded-md bg-[#1a1523] px-2 py-1 text-[11px] text-white opacity-0 shadow transition group-hover:opacity-100 group-focus-within:opacity-100">{label}</span>
      </span>
    );
  },
);
