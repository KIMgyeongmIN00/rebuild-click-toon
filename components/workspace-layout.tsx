import type { ReactNode } from "react";

/** App shell: navigation, then the page. (The workroom folds its own panel instead of hiding these.) */
export function WorkspaceLayout({
  children,
  nav,
}: {
  children: ReactNode;
  nav: ReactNode;
}) {
  return (
    <div className="flex min-h-dvh flex-col">
      {nav}
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
