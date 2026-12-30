"use client";

import { useT } from "@/lib/i18n/client";
import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, X, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { row } from "@/lib/ui/selected";

export type NavTab = { href: string; label: string; /** One line on what the page is for. */ hint: string; icon: LucideIcon; active: boolean };

/**
 * The main menu below `md`: a hamburger button and a list that opens under the header.
 * Closes on a pick, Esc, a tap outside, or when keyboard focus leaves it.
 */
export function MobileNav({ tabs }: { tabs: NavTab[] }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const menuId = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => { setOpen(false); }, [pathname]);
  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    const onFocus = (event: FocusEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("focusin", onFocus);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("focusin", onFocus);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={root} className="shrink-0 md:hidden">
      {/* -ml-3 lines the icon itself up with the page's 16px edge. */}
      <Button ref={trigger} variant="ghost" size="iconLg" type="button" onClick={() => setOpen((value) => !value)}
        aria-expanded={open} aria-controls={menuId} aria-label={open ? t("메뉴 닫기") : t("메뉴 열기")} className="-ml-3 [&_svg]:size-5">
        {open ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
      </Button>
      {open && (
        <>
          <div aria-hidden="true" onClick={() => setOpen(false)} className="fixed inset-x-0 bottom-0 top-14 bg-[var(--stage)]/30" />
          <nav id={menuId} aria-label={t("주 메뉴")}
            className="absolute inset-x-0 top-full max-h-[calc(100dvh-3.5rem)] overflow-y-auto border-b border-[var(--border)] bg-[var(--background)] p-2 shadow-lg">
            {tabs.map(({ href, label, hint, icon: Icon, active }) => (
              <Link key={href} href={href} onClick={() => setOpen(false)} aria-current={active ? "page" : undefined}
                className={`flex min-h-14 items-center gap-3 rounded-md px-3 py-2 text-sm transition ${row(active)}`}>
                <Icon size={18} aria-hidden="true" />
                <span className="min-w-0">
                  <span className="block">{t(label)}</span>
                  <span className="block text-xs font-normal text-[var(--muted)]">{t(hint)}</span>
                </span>
              </Link>
            ))}
          </nav>
        </>
      )}
    </div>
  );
}
