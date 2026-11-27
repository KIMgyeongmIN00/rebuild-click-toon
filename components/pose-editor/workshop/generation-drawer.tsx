"use client";

import { useEffect, useId, useState, type ReactNode } from "react";
import { ChevronDown, ChevronUp, RefreshCw, Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { StylePicker } from "@/components/pose-editor/workshop/style-picker";
import { PAINT_STYLES, TONES, type CurrentStyle } from "@/lib/pose/paint-styles";

const OPEN_KEY = "clicktoon:generation-drawer-open";

type GenerationDrawerProps = {
  style: CurrentStyle;
  onStyleChange: (style: CurrentStyle) => void;
  /** 자동 배경: true draws a fitting background, false a plain white one. */
  autoBackground: boolean;
  onAutoBackgroundChange: (on: boolean) => void;
  /** 초기화: 컬러 > 기본, 자동 배경 ON, 추가 프롬프트 공란. */
  onReset: () => void;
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
export function GenerationDrawer({ style, onStyleChange, autoBackground, onAutoBackgroundChange, onReset, extraPrompt, onExtraPromptChange, busy, genStatus, genError, usage, extra, onGenerate, onRetry }: GenerationDrawerProps) {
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
  const summary = `${TONES[PAINT_STYLES[style].tone].label} · ${PAINT_STYLES[style].label} · 배경 ${autoBackground ? "자동" : "흰색"}${extraPrompt.trim() ? " · 추가 프롬프트" : ""}`;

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
        <div id={drawerId} className="max-h-[min(56dvh,30rem)] space-y-3 overflow-y-auto px-4 pb-1 pt-3">
          <div className="flex items-center justify-between border-b border-[var(--foreground)]/15 pb-2">
            <span className="text-sm font-semibold">이미지 생성 설정</span>
            <button type="button" disabled={busy} onClick={onReset} className="text-[11px] text-[var(--muted)] underline-offset-2 hover:text-[var(--foreground)] hover:underline disabled:opacity-50">초기화</button>
          </div>
          <StylePicker value={style} disabled={busy} onChange={onStyleChange} />
          <div className="space-y-1 border-t border-[var(--foreground)]/15 pt-3">
            <div className="flex items-center justify-between">
              <span id={`${drawerId}-bg`} className="text-xs font-semibold">03. 자동 배경</span>
              <button type="button" role="switch" aria-checked={autoBackground} aria-labelledby={`${drawerId}-bg`} disabled={busy} onClick={() => onAutoBackgroundChange(!autoBackground)}
                className="flex items-center gap-2 text-[11px] font-medium disabled:opacity-50">
                <span className={autoBackground ? "text-[var(--accent)]" : "text-[var(--muted)]"}>{autoBackground ? "ON" : "OFF"}</span>
                <span className={`relative h-5 w-9 rounded-full transition ${autoBackground ? "bg-[var(--accent)]" : "bg-[var(--border)]"}`}>
                  <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${autoBackground ? "left-[18px]" : "left-0.5"}`} />
                </span>
              </button>
            </div>
            <p className="text-[10px] text-[var(--muted)]">자동 배경을 끄면 흰색 단일 배경으로 이미지가 생성돼요.</p>
            <div role="radiogroup" aria-label="배경 예시" className="grid grid-cols-2 gap-2 pt-1">
              {([[true, "자동 배경 ON", "구도와 상황에 어울리는 배경", "/styles/bg/auto.jpg"], [false, "자동 배경 OFF", "흰색 단일 배경 (#FFFFFF)", "/styles/bg/white.jpg"]] as const).map(([on, label, hint, src]) => (
                <button key={label} type="button" role="radio" aria-checked={autoBackground === on} disabled={busy} onClick={() => onAutoBackgroundChange(on)}
                  className={`flex flex-col overflow-hidden rounded-xl border text-left transition disabled:opacity-50 ${autoBackground === on ? "border-[var(--accent)] bg-[var(--accent)]/10 ring-2 ring-[var(--accent)]" : "border-[var(--border)] hover:border-[var(--accent)]/50 hover:bg-[var(--surface-2)]"}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- static sample image */}
                  <img src={src} alt="" loading="lazy" className="aspect-[4/3] w-full bg-white object-cover object-top" />
                  <span className="space-y-0.5 px-1.5 pb-1.5 pt-1">
                    <span className={`block text-[11px] leading-tight ${autoBackground === on ? "font-semibold text-[var(--accent)]" : "font-medium"}`}>{label}</span>
                    <span className="block text-[10px] leading-snug text-[var(--muted)]">{hint}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>
          <div className="border-t border-[var(--foreground)]/15 pt-3">
            <label htmlFor={promptId} className="mb-1.5 block text-xs font-semibold">
              04. 추가 프롬프트 <span className="font-normal text-[var(--muted)]">(선택)</span>
            </label>
            <Textarea id={promptId} className="border-0 bg-[var(--background)] shadow-none" rows={3} value={extraPrompt}
              onChange={(event) => onExtraPromptChange(event.target.value)} placeholder="추가로 반영하고 싶은 표정, 분위기, 소품 등을 자유롭게 입력해 주세요." />
            <p className="mt-1 text-[10px] text-[var(--muted)]">입력하지 않아도 이미지 생성이 가능해요.</p>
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
