"use client";

import { useT } from "@/lib/i18n/client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "@/lib/ui/toast";
import { invalidateAfterGeneration, queryKeys } from "@/lib/data/queries";
import { FRIENDLY, FriendlyError, friendlyGenerationFailure, friendlyResponseError } from "@/lib/ui/friendly-error";

/**
 * The image generation in flight, kept above the pages. Polling lives here,
 * so leaving the workroom (or reloading) does not lose it: the job keeps
 * being followed and the user is told when it ends wherever they are.
 */
const STORAGE_KEY = "clicktoon:active-generation";
/** After this the wait screen offers to step away; following continues. */
const STILL_RUNNING_MS = 5 * 60_000;

type Tracked = { id: string; startedAt: number; /** The wait screen was set aside; still followed. */ hidden: boolean };
export type GenerationPhase = "queued" | "processing" | "done" | "failed";
export type GenerationResult = { resultUrl: string; generationId: string; retryRootId: string | null; retryRemaining: number | null };

type GenerationState = {
  /** The followed generation, until the user has seen its outcome. */
  active: Tracked | null;
  phase: GenerationPhase | null;
  /** True once a running job passed the usual wait. */
  stillRunning: boolean;
  result: GenerationResult | null;
  /** User-facing failure text. */
  failure: string | null;
  start: (generationId: string) => void;
  /** Hide the wait screen but keep following (a toast reports the end). */
  hide: () => void;
  /** Show the wait screen again, e.g. after following a toast back. */
  show: () => void;
  /** The user has seen the outcome: stop following. */
  dismiss: () => void;
};

const GenerationContext = createContext<GenerationState | null>(null);

function readStored(): Tracked | null {
  try {
    const value = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "null");
    return value && typeof value.id === "string" && typeof value.startedAt === "number" ? { id: value.id, startedAt: value.startedAt, hidden: !!value.hidden } : null;
  } catch { return null; }
}
function writeStored(value: Tracked | null) {
  try {
    if (value) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
    else window.localStorage.removeItem(STORAGE_KEY);
  } catch { /* followed for this visit only */ }
}

type Row = { generation?: { status?: string; error_message?: string | null }; result_url?: string; retryRootId?: unknown; retryRemaining?: unknown };

export function GenerationProvider({ children }: { children: ReactNode }) {
  const t = useT();
  const client = useQueryClient();
  const router = useRouter();
  const pathname = usePathname();
  const [active, setActive] = useState<Tracked | null>(null);
  const [now, setNow] = useState(() => Date.now());

  // Resume a generation followed before a reload.
  useEffect(() => { setActive(readStored()); }, []);
  useEffect(() => { if (active !== null) writeStored(active); }, [active]);

  const query = useQuery({
    queryKey: queryKeys.generation(active?.id ?? "none"),
    enabled: !!active,
    queryFn: async (): Promise<Row> => {
      const response = await fetch(`/api/generations/${active!.id}`, { cache: "no-store" });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new FriendlyError(friendlyResponseError("generation", response.status, body.code));
      return body;
    },
    refetchInterval: (q) => {
      const status = q.state.data?.generation?.status;
      return status === "done" || status === "failed" ? false : 2000;
    },
    retry: 3,
  });

  const status = query.data?.generation?.status;
  const phase: GenerationPhase | null = !active ? null
    : query.isError ? "failed"
    : status === "done" || status === "failed" || status === "processing" ? status : "queued";
  const result = useMemo<GenerationResult | null>(() => active && phase === "done" && typeof query.data?.result_url === "string" ? {
    resultUrl: query.data.result_url,
    generationId: active.id,
    retryRootId: typeof query.data.retryRootId === "string" ? query.data.retryRootId : null,
    retryRemaining: typeof query.data.retryRemaining === "number" ? query.data.retryRemaining : null,
  } : null, [active, phase, query.data]);
  const failure = phase !== "failed" ? null
    : query.error instanceof FriendlyError ? query.error.message
    : friendlyGenerationFailure(query.data?.generation?.error_message);

  // A clock for "still running"; it stops once the job ends.
  const running = phase === "queued" || phase === "processing";
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => setNow(Date.now()), 5000);
    return () => window.clearInterval(timer);
  }, [running]);
  const stillRunning = !!active && running && now - active.startedAt > STILL_RUNNING_MS;

  const dismiss = useCallback(() => { setActive(null); writeStored(null); }, []);
  const hide = useCallback(() => setActive((current) => current && { ...current, hidden: true }), []);
  const show = useCallback(() => setActive((current) => current && { ...current, hidden: false }), []);
  const start = useCallback((generationId: string) => {
    const tracked = { id: generationId, startedAt: Date.now(), hidden: false };
    setNow(tracked.startedAt);
    // Stored now, not in the effect after the next render: the workshop drops
    // its leave-page guard as soon as this returns, and a reload in between
    // must still find the job.
    writeStored(tracked);
    setActive(tracked);
    invalidateAfterGeneration(client);
  }, [client]);

  // When it ends: refresh what depends on it, and tell a user who is not
  // looking at the wait screen (another page, or the screen set aside).
  const reported = useRef<string | null>(null);
  useEffect(() => {
    if (!active || (phase !== "done" && phase !== "failed") || reported.current === active.id) return;
    reported.current = active.id;
    invalidateAfterGeneration(client);
    const watching = pathname === "/workshop" && !active.hidden;
    if (watching) return;
    const open = () => { show(); router.push("/workshop"); };
    // Stays until acted on, so a finished image is not missed.
    if (phase === "done") toast.success(t("이미지가 완성됐어요!"), { id: `generation-${active.id}`, duration: Infinity, closeButton: true, action: { label: t("결과 보기"), onClick: open } });
    else toast.error(failure ?? FRIENDLY.busy, { id: `generation-${active.id}`, duration: Infinity, closeButton: true, action: { label: t("확인"), onClick: dismiss } });
  }, [active, phase, pathname, client, router, show, dismiss, failure, t]);

  const value = useMemo<GenerationState>(() => ({ active, phase, stillRunning, result, failure, start, hide, show, dismiss }),
    [active, phase, stillRunning, result, failure, start, hide, show, dismiss]);
  return <GenerationContext.Provider value={value}>{children}</GenerationContext.Provider>;
}

export function useGeneration(): GenerationState {
  const value = useContext(GenerationContext);
  if (!value) throw new Error("useGeneration needs <GenerationProvider>");
  return value;
}
