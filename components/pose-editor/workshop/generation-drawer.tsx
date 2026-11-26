"use client";

import { useEffect, useId, useState, type ReactNode } from "react";
import { ChevronDown, ChevronUp, RefreshCw, Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { StylePicker } from "@/components/pose-editor/workshop/style-picker";
import { PAINT_STYLES, type PaintStyle } from "@/lib/pose/paint-styles";

const OPEN_KEY = "clicktoon:generation-drawer-open";

type GenerationDrawerProps = {
  style: PaintStyle;
  onStyleChange: (style: PaintStyle) => void;
  extraPrompt: string;
  onExtraPromptChange: (prompt: string) => void;
  busy: boolean;
  genStatus: "queued" | "processing" | null;
  genError: string | null;
  /** Remaining generations and the credit cost, shown centered above the button. */
  usage?: ReactNode;
  /** Shown above the button when the balance is used up (e.g. a link to charge). */
  extra?: ReactNode;
  onGenerate: () => void;
  onRetry: () => void;
};

/**
 * The fixed bottom of the workshop panel (11-26 plan B): a divider with a
 * half-circle tab that opens the generation settings drawer (drawing style and
 * extra instruction), then the "이미지 생성" button, which starts right away.
 * The drawer's open state is remembered in this browser.
 */
export function GenerationDrawer({ style, onStyleChange, extraPrompt, onExtraPromptChange, busy, genStatus, genError, usage, extra, onGenerate, onRetry }: GenerationDrawerProps) {
  const [open, setOpen] = useState(false);
  const drawerId = useId();
  const promptId = useId();
  const status = genStatus === "queued" ? "대기 중…" : "생성 중…";

  useEffect(() => {
    try { if (window.localStorage.getItem(OPEN_KEY) === "1") setOpen(true); } catch { /* storage blocked */ }
  }, []);
  const toggle = () => setOpen((previous) => {
    const next = !previous;
    try { window.localStorage.setItem(OPEN_KEY, next ? "1" : "0"); } catch { /* storage blocked */ }
    return next;
  });
  const summary = `${PAINT_STYLES[style].label} · ${extraPrompt.trim() ? "추가 지시 있음" : "추가 지시 없음"}`;

  return (
    <div className="shrink-0 bg-[var(--surface)]">
      <div className="relative border-t border-[var(--border)]">
        {!open && <p className="absolute bottom-full left-4 mb-1 max-w-[60%] truncate text-[11px] text-[var(--muted)]">{summary}</p>}
        <button type="button" onClick={toggle} aria-expanded={open} aria-controls={drawerId} aria-label={open ? "생성 설정 접기" : "생성 설정 펼치기"} title={open ? "생성 설정 접기" : "생성 설정 펼치기"}
          className="absolute left-1/2 top-0 flex h-5 w-12 -translate-x-1/2 -translate-y-full items-center justify-center rounded-t-full border border-b-0 border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] transition hover:text-[var(--foreground)]">
          {open ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronUp size={14} aria-hidden="true" />}
        </button>
      </div>
      {open && (
        <div id={drawerId} className="max-h-[min(42dvh,22rem)] space-y-3 overflow-y-auto px-4 pb-1 pt-3">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold">그림 스타일</span>
              <span className="text-xs font-medium text-[var(--accent)]">{PAINT_STYLES[style].label}</span>
            </div>
            <StylePicker value={style} disabled={busy} onChange={onStyleChange} />
          </div>
          <div>
            <label htmlFor={promptId} className="mb-1.5 block text-xs font-semibold">
              추가 지시 <span className="font-normal text-[var(--muted)]">(선택)</span>
            </label>
            <Textarea id={promptId} className="border-0 bg-[var(--background)] shadow-none" rows={3} value={extraPrompt}
              onChange={(event) => onExtraPromptChange(event.target.value)} placeholder="예: 역동적인 카메라 앵글" />
          </div>
        </div>
      )}
      <div className="space-y-2 p-4 pt-3">
        {genError && !busy && (
          <div role="alert" className="flex items-center justify-between gap-2 rounded-md bg-[var(--danger)]/10 px-3 py-2">
            <p className="min-w-0 break-keep text-[11px] text-[var(--danger)]">{genError}</p>
            <Button variant="secondary" size="sm" type="button" onClick={onRetry}><RefreshCw /> 다시 시도</Button>
          </div>
        )}
        {usage && <div className="text-center text-[10px] text-[var(--muted)]">{usage}</div>}
        {extra}
        <Button type="button" onClick={onGenerate} disabled={busy} className="w-full">
          {busy ? <RefreshCw className="animate-spin" /> : <Wand2 />}
          {busy ? status : "이미지 생성"}
        </Button>
        <span className="sr-only" role="status">{busy ? status : ""}</span>
      </div>
    </div>
  );
}
