import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Nothing to show yet (DESIGN.md 4장): always centered. A whole page passes an icon, a title and the
 * next action; a list inside a panel passes only the sentence.
 */
export function EmptyState({ icon, title, children, action, className }: { icon?: ReactNode; title?: string; children?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] p-6 text-center", icon && "px-6 py-16", className)}>
      {icon && <span aria-hidden="true" className="mb-4 rounded-lg bg-[var(--surface-2)] p-4 text-[var(--accent)] [&_svg]:size-6">{icon}</span>}
      {title && <p className="font-semibold">{title}</p>}
      {children && <div className={cn("text-sm text-[var(--muted)]", title && "mt-2")}>{children}</div>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
