import type { ReactNode } from "react";

/** App shell: navigation, the page, then the footer. (The workroom folds its own panel instead of hiding these.) */
export function WorkspaceLayout({
  children,
  nav,
  footer,
}: {
  children: ReactNode;
  nav: ReactNode;
  footer: ReactNode;
}) {
  return (
    <div className="flex min-h-dvh flex-col">
      {nav}
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex-1">{children}</div>
        {footer}
      </div>
    </div>
  );
}
