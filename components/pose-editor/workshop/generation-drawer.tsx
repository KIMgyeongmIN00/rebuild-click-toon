"use client";

import { useT } from "@/lib/i18n/client";
import { useEffect, useId, useRef, useState, type ReactNode, type UIEvent } from "react";
import { ChevronDown, ChevronUp, RefreshCw, Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { StylePicker, type OwnStyles } from "@/components/pose-editor/workshop/style-picker";
import type { CurrentStyle } from "@/lib/pose/paint-styles";
import { ChoiceButton } from "@/components/ui/choice-button";

type Background = "auto" | "white" | "transparent";

const BACKGROUND_CHOICES: readonly { value: Background; label: string; hint: string; src?: string }[] = [
  { value: "auto", label: "자동 배경", hint: "구도와 상황에 어울리는 배경", src: "/styles/bg/auto.jpg" },
  { value: "white", label: "흰색 배경", hint: "흰색 단일 배경 (#FFFFFF)", src: "/styles/bg/white.jpg" },
  { value: "transparent", label: "투명", hint: "배경이 투명한 PNG로 저장돼요" },
];

const OPEN_KEY = "clicktoon:generation-drawer-open";

type GenerationDrawerProps = {
  style: CurrentStyle;
  onStyleChange: (style: CurrentStyle, drawingStyleId: string | null) => void;
  ownStyles?: OwnStyles;
  /** 배경: auto draws a fitting scene, white a plain #FFFFFF one, transparent a PNG with alpha. */
  background: Background;
  onBackgroundChange: (background: Background) => void;
  /** 초기화: 컬러 > 기본, 자동 배경, 더 원하는 것 공란. */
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
 * extra instruction), then the "이 자세로 그림 만들기" button, which starts right away.
 * The drawer's open state is remembered in this browser.
 *
 * Open, the drawer covers the whole panel on wide screens (the panel needs
 * `relative`; below `lg` the panel has no fixed height, so it opens in place).
 * 01~03 scroll; 04 더 원하는 것 stays at the bottom above the button and steps
 * aside while the list scrolls down, back on scrolling up, at the end, or while
 * it is being typed in (분석 문서 6장 10단계).
 */
export function GenerationDrawer({ style, onStyleChange, ownStyles, background, onBackgroundChange, onReset, extraPrompt, onExtraPromptChange, busy, genStatus, genError, usage, extra, onGenerate, onRetry }: GenerationDrawerProps) {
  const t = useT();
  const [open, setOpen] = useState(false);
  // 04 steps aside while the settings list scrolls down.
  const [promptHidden, setPromptHidden] = useState(false);
  const lastScroll = useRef(0);
  const promptFocused = useRef(false);
  const drawerId = useId();
  const promptId = useId();
  const status = genStatus === "queued" ? t("대기 중…") : t("생성 중…");

  useEffect(() => {
    try { if (window.localStorage.getItem(OPEN_KEY) === "1") setOpen(true); } catch { /* storage blocked */ }
  }, []);
  const toggle = () => setOpen((previous) => {
    const next = !previous;
    setPromptHidden(false);
    try { window.localStorage.setItem(OPEN_KEY, next ? "1" : "0"); } catch { /* storage blocked */ }
    return next;
  });

  const onListScroll = (event: UIEvent<HTMLDivElement>) => {
    const list = event.currentTarget;
    const top = list.scrollTop;
    const atEnd = top + list.clientHeight >= list.scrollHeight - 4;
    const down = top > lastScroll.current + 2;
    const up = top < lastScroll.current - 2;
    lastScroll.current = top;
    if (atEnd || up || top <= 0 || promptFocused.current) setPromptHidden(false);
    else if (down) setPromptHidden(true);
  };
  const toggleButton = <Button variant="plain" type="button" onClick={toggle} aria-expanded={open} aria-controls={drawerId} aria-label={open ? t("생성 설정 접기") : t("생성 설정 펼치기")} title={open ? t("생성 설정 접기") : t("생성 설정 펼치기")}
    className={`absolute left-1/2 top-0 z-[1] flex h-5 w-12 -translate-x-1/2 -translate-y-full items-center justify-center rounded-t-full border border-b-0 border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] transition hover:text-[var(--foreground)] ${open ? "lg:translate-y-0 lg:rounded-b-full lg:rounded-t-none lg:border-b lg:border-t-0" : ""}`}>
    {open ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronUp size={14} aria-hidden="true" />}
  </Button>;

  return (
    <div data-generation-drawer={open ? "open" : "closed"} className={`shrink-0 bg-[var(--surface)] ${open ? "flex flex-col lg:absolute lg:inset-0 lg:z-20" : ""}`}>
      <div className="relative shrink-0 border-t border-[var(--border)]">{toggleButton}</div>
      {open && (
        <div id={drawerId} onScroll={onListScroll} data-drawer-list="" className="max-h-[min(48dvh,26rem)] min-h-0 space-y-3 overflow-y-auto px-4 pb-1 pt-3 lg:max-h-none lg:flex-1 lg:pt-6">
          <div className="flex items-center justify-between border-b border-[var(--foreground)]/15 pb-2">
            <span className="text-sm font-semibold">{t("그림 설정")}</span>
            <Button variant="link" size="text" type="button" disabled={busy} onClick={onReset}>{t("초기화")}</Button>
          </div>
          <StylePicker value={style} own={ownStyles} disabled={busy} onChange={onStyleChange} />
          <div className="space-y-1 border-t border-[var(--foreground)]/15 pt-3">
            <span id={`${drawerId}-bg`} className="block text-xs font-semibold">{t("03. 배경")}</span>
            <p className="text-[10px] text-[var(--muted)]">{t("투명을 고르면 배경이 비어 있는 PNG로 저장돼요.")}</p>
            <div role="radiogroup" aria-labelledby={`${drawerId}-bg`} className="grid grid-cols-3 gap-2 pt-1">
              {BACKGROUND_CHOICES.map(({ value, label, hint, src }) => (
                <ChoiceButton look="card" selected={background === value} key={value} type="button" role="radio" aria-checked={background === value} disabled={busy} onClick={() => onBackgroundChange(value)}
                  className="flex flex-col overflow-hidden text-left">
                  {src ? (
                    // eslint-disable-next-line @next/next/no-img-element -- static sample image
                    <img src={src} alt="" loading="lazy" className="aspect-[4/3] w-full bg-[var(--surface)] object-cover object-top" />
                  ) : (
                    <span aria-hidden="true" className="block aspect-[4/3] w-full bg-[var(--surface)]" style={{ backgroundImage: "conic-gradient(var(--border) 25%, transparent 0 50%, var(--border) 0 75%, transparent 0)", backgroundSize: "16px 16px" }} />
                  )}
                  <span className="px-2 pb-2 pt-1">
                    <span className={`block text-[11px] leading-tight ${background === value ? "font-semibold text-[var(--accent)]" : "font-medium"}`}>{t(label)}</span>
                    <span className="block text-[10px] leading-snug text-[var(--muted)]">{t(hint)}</span>
                  </span>
                </ChoiceButton>
              ))}
            </div>
          </div>
        </div>
      )}
      {open && (
        <div data-drawer-prompt="" data-hidden={promptHidden ? "" : undefined}
          className={`grid shrink-0 border-t border-[var(--foreground)]/15 px-4 transition-[grid-template-rows,padding] duration-200 ${promptHidden ? "grid-rows-[0fr] pt-0" : "grid-rows-[1fr] pt-3"}`}>
          <div className="min-h-0 overflow-hidden">
            <label htmlFor={promptId} className="mb-1 block text-xs font-semibold">
              {t("04. 더 원하는 것")} <span className="font-normal text-[var(--muted)]">{t("(선택)")}</span>
            </label>
            <Textarea id={promptId} className="border-0 bg-[var(--background)] shadow-none" rows={3} value={extraPrompt} tabIndex={promptHidden ? -1 : undefined}
              onFocus={() => { promptFocused.current = true; setPromptHidden(false); }} onBlur={() => { promptFocused.current = false; }}
              onChange={(event) => onExtraPromptChange(event.target.value)} placeholder={t("예: 웃는 얼굴, 비 오는 밤, 우산을 든 손")} />
            <p className="mt-1 text-[11px] text-[var(--muted)]">{t("글로 적으면 그림에 반영해요. 안 적어도 돼요")}</p>
          </div>
        </div>
      )}
      <div className="shrink-0 space-y-2 p-4 pt-3">
        {genError && !busy && (
          <div role="alert" className="flex items-center justify-between gap-2 rounded-md bg-[var(--danger)]/10 px-3 py-2">
            <p className="min-w-0 break-keep text-[11px] text-[var(--danger)]">{t(genError)}</p>
            <Button variant="secondary" size="sm" type="button" onClick={onRetry}><RefreshCw /> {t("다시 시도")}</Button>
          </div>
        )}
        {usage && <div className="text-center text-[10px] text-[var(--muted)]">{usage}</div>}
        {extra}
        <Button type="button" data-generate-button="" onClick={onGenerate} disabled={busy} className="w-full">
          {busy ? <RefreshCw className="animate-spin" /> : <Wand2 />}
          {busy ? t(status) : t("이 자세로 그림 만들기")}
        </Button>
        <span className="sr-only" role="status">{busy ? t(status) : ""}</span>
      </div>
    </div>
  );
}
