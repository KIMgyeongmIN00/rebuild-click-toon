"use client";

import { usePathname } from "next/navigation";
import { createContext, useContext, useState, type ReactNode } from "react";

const WorkspaceDisplayContext = createContext<{ expanded: boolean; toggle: () => void } | null>(null);
export const useWorkspaceDisplay = () => useContext(WorkspaceDisplayContext);

/** 포즈 작업실에서만 공통 내비게이션을 숨기는 화면 확장 모드. */
export function WorkspaceLayout({
  children,
  nav,
  footer,
}: {
  children: ReactNode;
  nav: ReactNode;
  footer: ReactNode;
}) {
  const pathname = usePathname();
  const [expanded, setExpanded] = useState(false);
  const isStudio = pathname === "/workshop";
  const isExpanded = isStudio && expanded;

  return (
    <WorkspaceDisplayContext.Provider value={isStudio ? { expanded: isExpanded, toggle: () => { setExpanded((current) => !current); if (!isExpanded) window.scrollTo({ top: 0 }); } } : null}>
    <div className="flex min-h-dvh flex-col">
      <div className={isExpanded ? "hidden" : "contents"}>{nav}</div>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className={isExpanded ? "flex-1 lg:[&>main]:h-dvh" : "flex-1"}>
          {children}
        </div>
        <div className={isExpanded ? "hidden" : "contents"}>{footer}</div>
      </div>
    </div>
    </WorkspaceDisplayContext.Provider>
  );
}
