"use client";
import { useT } from "@/lib/i18n/client";
import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";

export function AccordionSection({
  icon,
  title,
  badge,
  defaultOpen = false,
  forceOpen = false,
  children,
}: {
  icon: ReactNode;
  title: string;
  badge?: string | null;
  defaultOpen?: boolean;
  // 외부 상태로 강제로 펼침(예: 생성 결과/실패 표시). 끄면 내부 토글을 따른다.
  forceOpen?: boolean;
  children: ReactNode;
}) {
  const t = useT();
  const [open, setOpen] = useState(defaultOpen);
  const isOpen = forceOpen || open;
  return (
    <div className="rounded-lg bg-[var(--surface)]">
      <Button variant="plain"
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={isOpen}
        className="flex w-full items-center gap-2 rounded-lg px-4 py-3 text-left transition hover:bg-[var(--surface-2)]"
      >
        <span className="shrink-0 text-[var(--accent)]">{icon}</span>
        <span className="text-sm font-medium text-[var(--foreground)]">
          {t(title)}
        </span>
        {badge ? (
          <span className="max-w-[40%] truncate rounded bg-[var(--accent)]/15 px-2 py-1 text-[10px] text-[var(--accent)]">
            {badge}
          </span>
        ) : null}
        <ChevronDown
          size={16}
          className={[
            "ml-auto shrink-0 text-[var(--muted)] transition-transform",
            isOpen ? "rotate-180" : "",
          ].join(" ")}
        />
      </Button>
      {isOpen ? (
        <div className="space-y-4 px-4 pb-4 pt-1">
          {children}
        </div>
      ) : null}
    </div>
  );
}
