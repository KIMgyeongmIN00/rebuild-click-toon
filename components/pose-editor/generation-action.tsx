"use client";

import { useId, useState } from "react";
import { ChevronDown, RefreshCw, Wand2 } from "lucide-react";
import { ProviderPicker } from "@/components/pose-editor/provider-picker";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { Provider } from "@/lib/providers/types";

type GenerationActionProps = {
  provider: Provider;
  onProviderChange: (provider: Provider) => void;
  extraPrompt: string;
  onExtraPromptChange: (prompt: string) => void;
  busy: boolean;
  genStatus: "queued" | "processing" | null;
  genError: string | null;
  onGenerate: () => void;
  onRetry: () => void;
};

/** Opens generation settings from the persistent action area without starting a job. */
export function GenerationAction({
  provider,
  onProviderChange,
  extraPrompt,
  onExtraPromptChange,
  busy,
  genStatus,
  genError,
  onGenerate,
  onRetry,
}: GenerationActionProps) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const promptId = useId();
  const status = genStatus === "queued" ? "대기 중…" : "생성 중…";

  return (
    <div className="space-y-2">
      {open && (
        <div id={panelId} className="max-h-[min(45dvh,24rem)] space-y-3 overflow-y-auto rounded-xl bg-[var(--surface-2)] p-3">
          <div className="space-y-2">
            <p className="text-xs font-medium">AI 모델</p>
            <ProviderPicker value={provider} onChange={onProviderChange} />
          </div>
          <div>
            <label htmlFor={promptId} className="mb-1.5 block text-xs font-medium">
              추가 지시 <span className="font-normal text-[var(--muted)]">(선택)</span>
            </label>
            <Textarea
              id={promptId}
              className="border-0 bg-[var(--surface)] shadow-none"
              rows={3}
              value={extraPrompt}
              onChange={(event) => onExtraPromptChange(event.target.value)}
              placeholder="예: 역동적인 카메라 앵글"
            />
          </div>
          {genError && !busy && (
            <div role="alert" className="space-y-2 rounded-md bg-[var(--danger)]/10 p-3">
              <p className="text-xs font-medium text-[var(--danger)]">생성 실패</p>
              <p className="break-keep text-[11px] text-[var(--muted)]">{genError}</p>
              <Button variant="secondary" type="button" onClick={onRetry} className="w-full">
                <RefreshCw /> 다시 시도
              </Button>
            </div>
          )}
          <Button type="button" onClick={onGenerate} disabled={busy} className="w-full">
            {busy ? <RefreshCw className="animate-spin" /> : <Wand2 />}
            {busy ? status : "이미지 생성하기"}
          </Button>
        </div>
      )}
      {!open && genError && !busy && (
        <p role="alert" className="text-center text-xs text-[var(--danger)]">생성에 실패했습니다. 설정을 열어 확인해 주세요.</p>
      )}
      <Button
        type="button"
        variant={open ? "secondary" : "default"}
        onClick={() => setOpen((previous) => !previous)}
        aria-expanded={open}
        aria-controls={panelId}
        className="w-full"
      >
        {busy ? <RefreshCw className="animate-spin" /> : <Wand2 />}
        {busy ? status : open ? "생성 설정 닫기" : "이미지 생성"}
        <ChevronDown className={open ? "rotate-180" : ""} />
      </Button>
      <span className="sr-only" role="status">{busy ? status : ""}</span>
    </div>
  );
}
