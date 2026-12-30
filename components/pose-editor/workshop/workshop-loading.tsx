"use client";

import { useT } from "@/lib/i18n/client";
import { useEffect, useState } from "react";
import { LoaderCircle } from "lucide-react";

/** After this the wait is long enough to say why. */
const SLOW_MS = 6_000;

/** In the middle of the canvas box while there is nothing to pose yet. DOM, never captured; the pointer passes through. */
export function CanvasLoadingNote({ title, detail }: { title: string; detail: string }) {
  const t = useT();
  return (
    <div className="pointer-events-none absolute inset-0 z-[2] flex items-center justify-center p-4">
      <div role="status" data-canvas-loading="" className="flex max-w-full items-center gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-left shadow-md">
        <LoaderCircle size={20} aria-hidden="true" className="shrink-0 animate-spin text-[var(--accent)] motion-reduce:animate-none" />
        <div className="min-w-0 space-y-1">
          <p className="text-sm font-medium">{t(title)}</p>
          <p className="text-xs leading-relaxed text-[var(--muted)]">{t(detail)}</p>
        </div>
      </div>
    </div>
  );
}

/** The 3D code and the mannequin file are on their way; the panel beside the canvas already works. */
export function MannequinLoadingNote() {
  const t = useT();
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(timer);
  }, []);
  return <CanvasLoadingNote title={t("마네킹을 불러오는 중이에요")} detail={slow
    ? t("연결이 느려서 조금 더 걸리고 있어요. 먼저 골라 둔 캐릭터와 자세는 그대로 적용돼요.")
    : t("그동안 캐릭터와 자세를 먼저 골라 보세요.")} />;
}

/** The workroom's outline in the server HTML, before any of its code has arrived; search engines read its heading and introduction. Same boxes as page.tsx and workshop-canvas.tsx. */
export function WorkshopFallback() {
  const t = useT();
  return (
    <main aria-busy="true" className="grid grid-cols-1 gap-4 p-4 lg:h-[calc(100dvh-4rem)] lg:grid-cols-[minmax(0,1fr)_320px] lg:grid-rows-[minmax(0,1fr)] xl:grid-cols-[minmax(0,1fr)_360px]">
      <div className="flex min-h-[55vh] flex-col overflow-hidden rounded-lg bg-[var(--canvas-surround)] p-4">
        <div className="relative flex-1 overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--canvas-surround)]">
          <CanvasLoadingNote title={t("작업실을 준비하고 있어요")} detail={t("곧 마네킹으로 자세를 잡을 수 있어요.")} />
        </div>
      </div>
      <div className="min-h-[60vh] space-y-2 rounded-lg border border-[var(--border)] bg-[var(--background)] p-4 lg:min-h-0">
        <h1 className="text-lg font-semibold tracking-tight">{t("포즈 작업실")}</h1>
        <p className="text-sm text-[var(--muted)]">{t("3D 마네킹의 관절을 움직이거나 사진에서 구도를 가져와 자세를 잡고, 내 캐릭터가 그 자세를 취한 장면을 AI로 그리는 곳이에요.")}</p>
      </div>
    </main>
  );
}
