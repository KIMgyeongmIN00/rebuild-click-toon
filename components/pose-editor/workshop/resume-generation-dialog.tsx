"use client";

import { useT } from "@/lib/i18n/client";
import { useEffect, useRef } from "react";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useDialogFocus } from "@/lib/ui/use-dialog-focus";

type Props = {
  open: boolean;
  /** One line on what a generation costs this member, or null when free of limits. */
  usage: string | null;
  onConfirm: () => void;
  onClose: () => void;
};

/**
 * Asked once after logging in when the visitor had pressed "이 자세로 그림 만들기" before:
 * the scene is already restored, and generating spends a credit, so it never
 * starts by itself.
 */
export function ResumeGenerationDialog({ open, usage, onConfirm, onClose }: Props) {
  const t = useT();
  const dialog = useRef<HTMLDivElement>(null);
  const confirm = useRef<HTMLButtonElement>(null);
  useDialogFocus(dialog, open);
  // The next step is generating: put the keyboard there, not on "later".
  useEffect(() => { if (open) confirm.current?.focus({ preventScroll: true }); }, [open]);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-[var(--backdrop)] sm:items-center sm:p-6" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div ref={dialog} role="dialog" aria-modal="true" aria-labelledby="resume-generation-title" aria-describedby="resume-generation-desc" className="w-full max-w-md rounded-t-xl bg-[var(--background)] p-6 shadow-xl sm:rounded-xl">
        <h2 id="resume-generation-title" className="text-center text-lg font-semibold">{t("로그인 전에 만든 장면을 이어서 생성할까요?")}</h2>
        <p id="resume-generation-desc" className="mt-2 text-center text-sm leading-relaxed text-[var(--muted)]">{t("로그인 전에 그림 만들기를 눌렀던 장면을 그대로 불러왔어요.")}</p>

        {usage && <p className="mt-3 text-center text-xs text-[var(--muted)]">{usage}</p>}

        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row">
          <Button variant="secondary" className="sm:flex-1" onClick={onClose}>{t("나중에 할게요")}</Button>
          <Button ref={confirm} className="sm:flex-1" onClick={onConfirm}><Sparkles aria-hidden="true" /> {t("이어서 생성")}</Button>
        </div>
        <p className="mt-3 text-center text-[11px] text-[var(--muted)]">{t("나중에 하면 장면은 그대로 두고, ‘이 자세로 그림 만들기’ 버튼으로 언제든 생성할 수 있어요.")}</p>
      </div>
    </div>
  );
}
