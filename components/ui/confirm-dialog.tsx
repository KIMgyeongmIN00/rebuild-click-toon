"use client";

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { useDialogFocus } from "@/lib/ui/use-dialog-focus";

export type ConfirmOptions = {
  title: string;
  description?: ReactNode;
  /** 확인 버튼 문구. 동사로 끝낸다(예: "계속 생성", "삭제하기"). */
  confirmLabel?: string;
  cancelLabel?: string;
  /** danger: 되돌릴 수 없는 동작(삭제 등). 확인 버튼이 빨간색이 된다. */
  tone?: "default" | "danger";
};

type Props = ConfirmOptions & {
  open: boolean;
  onConfirm: () => void;
  onCancel: () => void;
};

/**
 * 브라우저 confirm 대신 쓰는 확인 창. role="alertdialog"로 제목·설명을 읽어 주고,
 * 포커스를 가두며(처음은 취소 버튼), Esc·바깥 클릭은 취소, 닫히면 포커스를 돌려준다.
 */
export function ConfirmDialog({ open, title, description, confirmLabel = "확인", cancelLabel = "취소", tone = "default", onConfirm, onCancel }: Props) {
  const dialog = useRef<HTMLDivElement>(null);
  const id = useId();
  useDialogFocus(dialog, open);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // 뒤에 있는 화면의 Esc 단축키(선택 해제 등)가 같이 돌지 않게 한다.
      event.stopPropagation();
      event.preventDefault();
      onCancel();
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [open, onCancel]);
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-[var(--foreground)]/60 sm:items-center sm:p-6" onMouseDown={(event) => { if (event.target === event.currentTarget) onCancel(); }}>
      <div ref={dialog} role="alertdialog" aria-modal="true" aria-labelledby={`${id}-title`} aria-describedby={description ? `${id}-desc` : undefined}
        className="w-full max-w-md rounded-t-xl bg-[var(--background)] p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] text-left shadow-xl sm:rounded-xl sm:pb-6">
        <h2 id={`${id}-title`} className="text-lg font-semibold leading-snug tracking-tight">{title}</h2>
        {description && <div id={`${id}-desc`} className="mt-2 text-sm leading-relaxed text-[var(--muted)]">{description}</div>}
        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          {/* 취소가 DOM에서 먼저 와서 처음 포커스를 받는다 — Enter 한 번으로 실행되지 않게. */}
          <Button type="button" variant="secondary" className="h-10 rounded-md sm:h-9" onClick={onCancel}>{cancelLabel}</Button>
          <Button type="button" variant={tone === "danger" ? "danger" : "default"} className="h-10 rounded-md sm:h-9" onClick={onConfirm}>{confirmLabel}</Button>
        </div>
      </div>
    </div>
  );
}

type Pending = { options: ConfirmOptions; resolve: (ok: boolean) => void };

/**
 * `const { confirm, dialog } = useConfirm();` — 화면에 `{dialog}`를 렌더하고
 * `if (!(await confirm({ title }))) return;`처럼 쓴다. 한 번 열린 창은 처음 누른
 * 버튼으로 한 번만 끝난다(연타해도 true는 한 번). 새 확인이 오거나 화면이
 * 사라지면 열려 있던 확인은 취소(false)로 끝난다.
 */
export function useConfirm() {
  const [pending, setPending] = useState<Pending | null>(null);
  const pendingRef = useRef<Pending | null>(null);

  const settle = useCallback((ok: boolean) => {
    const current = pendingRef.current;
    if (!current) return;
    pendingRef.current = null;
    setPending(null);
    current.resolve(ok);
  }, []);

  const confirm = useCallback((options: ConfirmOptions) => new Promise<boolean>((resolve) => {
    pendingRef.current?.resolve(false);
    const next = { options, resolve };
    pendingRef.current = next;
    setPending(next);
  }), []);

  useEffect(() => () => { pendingRef.current?.resolve(false); pendingRef.current = null; }, []);

  const onConfirm = useCallback(() => settle(true), [settle]);
  const onCancel = useCallback(() => settle(false), [settle]);

  const dialog = pending ? <ConfirmDialog open {...pending.options} onConfirm={onConfirm} onCancel={onCancel} /> : null;
  return { confirm, dialog };
}
