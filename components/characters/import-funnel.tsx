"use client";
import { useT } from "@/lib/i18n/client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "@/lib/ui/toast";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ImageDrop, acceptedImages } from "@/components/characters/image-drop";
import { startConcept, waitForConcept } from "@/components/characters/concept-job";
import { HourlyUsage } from "@/components/pose-editor/hourly-usage";
import { invalidateCharacters, queryKeys } from "@/lib/data/queries";
import { track } from "@/lib/analytics/browser";
import { NAME_MAX } from "@/lib/characters/creation";
import { fileUrl } from "@/lib/image/file-url";
import { splitViews } from "@/lib/image/split-views";
import { makeThumbnail } from "@/lib/image/thumbnail";
import { ALLOWED_MIME } from "@/lib/storage/character-upload";
import { FRIENDLY, FriendlyError, friendlyMessage, friendlyResponseError } from "@/lib/ui/friendly-error";

type View = "side" | "back";
const LABELS = { front: "앞", side: "옆", back: "뒤" } as const;
/** A charged job whose side and back were not confirmed yet, so a closed page can come back to it. */
type Job = { characterId: string; generationId: string; name: string };
const JOB_KEY = "clicktoon:character-views";
export function readViewsJob(): Job | null {
  try {
    const job = JSON.parse(localStorage.getItem(JOB_KEY) ?? "null");
    return job && [job.characterId, job.generationId, job.name].every((value) => typeof value === "string") ? job : null;
  } catch { return null; }
}
function saveJob(job: Job | null) {
  try {
    if (job) localStorage.setItem(JOB_KEY, JSON.stringify(job));
    else localStorage.removeItem(JOB_KEY);
  } catch { /* storage is off */ }
}

export function ImportFunnel({ cost, onBack }: { cost: string; onBack: () => void }) {
  const t = useT();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [files, setFiles] = useState<Record<"front" | View, File | null>>({ front: null, side: null, back: null });
  const [drawn, setDrawn] = useState<Record<View, boolean>>({ side: false, back: false });
  const [frontUrl, setFrontUrl] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [job, setJob] = useState<Job | null>(readViewsJob);
  const [retries, setRetries] = useState(0);
  const [phase, setPhase] = useState<"form" | "drawing" | "check">(job ? "drawing" : "form");
  const [busy, setBusy] = useState<View | "save" | null>(null);
  const [error, setError] = useState("");
  const waiting = useRef<AbortController | null>(null);

  const complete = !!(files.front && files.side && files.back);
  const set = (key: "front" | View, file: File | null) => { setError(""); setFiles((current) => ({ ...current, [key]: file })); if (key !== "front") setDrawn((current) => ({ ...current, [key]: false })); };

  /** Waits for a sheet and puts the asked sides in place. False: it is still being drawn. */
  async function receive(current: Job, sides: View[], signal: AbortSignal): Promise<boolean> {
    const result = await waitForConcept(current.generationId, signal);
    if (!result) return false;
    const views = await splitViews(result.url);
    signal.throwIfAborted();
    setRetries(result.retryRemaining);
    setFiles((now) => ({ ...now, ...Object.fromEntries(sides.map((side) => [side, views[side]])) }));
    setDrawn((now) => ({ ...now, ...Object.fromEntries(sides.map((side) => [side, true])) }));
    return true;
  }
  function begin() { waiting.current?.abort(); waiting.current = new AbortController(); return waiting.current.signal; }

  // Return to a job left on an earlier visit.
  const resumed = useRef(job);
  useEffect(() => {
    const left = resumed.current;
    if (left) void (async (signal) => {
      try {
        const response = await fetch(`/api/characters/${left.characterId}`, { cache: "no-store", signal });
        if (!response.ok) throw new FriendlyError(friendlyResponseError("character", response.status));
        const { character } = await response.json();
        setName(character.name);
        setFrontUrl(character.ref_url);
        if (await receive(left, ["side", "back"], signal)) setPhase("check");
        else { toast.info(FRIENDLY.stillRunningConcept, { duration: 10000 }); router.replace("/characters"); }
      } catch (cause) {
        if (signal.aborted) return;
        // A dropped connection keeps the job, so the next visit can still show it.
        if (cause instanceof FriendlyError) saveJob(null);
        setJob(null);
        setError(friendlyMessage(cause, FRIENDLY.busy));
        setPhase("form");
      }
    })(begin());
    return () => waiting.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, for the job found on arrival
  }, []);

  async function register() {
    if (!files.front) return setError(FRIENDLY.characterFrontRequired);
    if (!name.trim()) return setError(FRIENDLY.characterNameRequired);
    setError("");
    const meta = JSON.stringify({ mainConcept: name.trim(), proportions: {}, tags: [] });
    const form = new FormData();
    form.set("name", name.trim());
    form.set("meta", meta);
    const thumb = await makeThumbnail(files.front).catch(() => null);
    if (thumb) form.set("thumb", thumb);
    if (complete) {
      setBusy("save");
      try {
        for (const key of ["front", "side", "back"] as const) form.set(key, files[key]!);
        const response = await fetch("/api/characters", { method: "POST", body: form });
        const json = await response.json().catch(() => ({}));
        if (!response.ok) throw new FriendlyError(friendlyResponseError("character", response.status, json.code));
        track("character_created", { mode: "upload", storage: "server" });
        void queryClient.invalidateQueries({ queryKey: queryKeys.hourlyUsage });
        finish(json.character.id);
      } catch (cause) { setError(friendlyMessage(cause, FRIENDLY.characterSave)); setBusy(null); }
      return;
    }
    const sides = (["side", "back"] as const).filter((side) => !files[side]);
    const signal = begin();
    setPhase("drawing");
    try {
      form.set("mode", "views");
      form.set("file", files.front);
      const started = { ...await startConcept(form), name: name.trim() };
      setJob(started);
      saveJob(started);
      invalidateCharacters(queryClient);
      if (await receive(started, sides, signal)) return setPhase("check");
      toast.info(FRIENDLY.stillRunningConcept, { duration: 10000 });
      router.replace("/characters");
    } catch (cause) {
      if (signal.aborted) return;
      if (cause instanceof FriendlyError) saveJob(null);
      setJob(null);
      setError(`${friendlyMessage(cause, FRIENDLY.busy)} ${FRIENDLY.failedNotCharged}`);
      setPhase("form");
    }
  }

  async function redraw(side: View) {
    if (!job) return;
    setBusy(side);
    setError("");
    const signal = begin();
    try {
      track("generation_retry_requested", { kind: "concept" });
      const response = await fetch(`/api/generations/${job.generationId}/retry`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idempotencyKey: crypto.randomUUID() }) });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) throw new FriendlyError(friendlyResponseError("generation", response.status, json.code));
      const next = { ...job, generationId: json.generationId as string };
      if (await receive(next, [side], signal)) { setJob(next); saveJob(next); }
      else setError(FRIENDLY.busy);
    } catch (cause) {
      if (signal.aborted) return;
      setError(friendlyMessage(cause, FRIENDLY.busy));
    }
    setBusy(null);
  }

  async function confirm() {
    if (!job || !files.side || !files.back) return;
    setBusy("save");
    setError("");
    try {
      const form = new FormData();
      form.set("side", files.side);
      form.set("back", files.back);
      const response = await fetch(`/api/characters/${job.characterId}/views`, { method: "POST", body: form });
      if (!response.ok) throw new FriendlyError(friendlyResponseError("character", response.status));
      finish(job.characterId);
    } catch (cause) { setError(friendlyMessage(cause, FRIENDLY.characterSave)); setBusy(null); }
  }
  function finish(id: string) {
    saveJob(null);
    invalidateCharacters(queryClient);
    toast.success(t("캐릭터를 등록했어요"));
    router.replace(`/characters/${id}`);
  }

  if (phase === "drawing") return (
    <div role="status" className="flex min-h-80 flex-col items-center justify-center gap-3 text-center text-sm text-[var(--muted)]">
      <RefreshCw size={24} aria-hidden="true" className="animate-spin" />
      <p className="font-medium text-[var(--foreground)]">{t("앞 그림을 보고 옆·뒤를 그리고 있어요")}</p>
      <p className="break-keep">{t("1~2분쯤 걸려요. 나갔다가 이 화면으로 다시 오면 이어서 확인할 수 있어요.")}</p>
    </div>
  );

  const front = files.front ? fileUrl(files.front) : frontUrl;
  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="text-xl font-semibold tracking-tight">{phase === "check" ? t("옆·뒤 모습이 원하는 캐릭터가 맞나요?") : t("캐릭터의 앞·옆·뒤 그림을 올려 주세요")}</h1>
      <p className="mt-1 break-keep text-sm text-[var(--muted)]">{phase === "check" ? t("앞 그림을 보고 만든 옆·뒤예요. 다르면 다시 만들거나 직접 올릴 수 있어요.") : t("등록해 두면 뒤돌아선 장면도 같은 머리와 옷으로 그려요. 앞 그림만 있으면 옆·뒤는 만들어 드려요.")}</p>
      <div className="mt-6 grid grid-cols-3 gap-2 sm:gap-4">
        {(["front", "side", "back"] as const).map((key) => (
          <div key={key} className="min-w-0 space-y-2">
            <p className="text-sm font-semibold">{t(LABELS[key])} <span className={key === "front" && phase === "form" ? "text-xs font-normal text-[var(--danger)]" : "text-xs font-normal text-[var(--muted)]"}>{phase === "form" ? key === "front" ? t("필수") : t("선택") : key !== "front" && drawn[key] ? t("만든 그림") : t("올린 그림")}</span></p>
            {phase === "form" ? <ImageDrop label={t(LABELS[key])} value={files[key]} onChange={(file) => set(key, file)} /> : (
              <div className="relative aspect-[3/4] overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)]">
                {(key === "front" ? front : files[key]) && (
                  // eslint-disable-next-line @next/next/no-img-element -- local or private picture
                  <img src={key === "front" ? front! : fileUrl(files[key]!)} alt={t("{0} 모습", t(LABELS[key]))} className="h-full w-full object-contain" />
                )}
                {busy === key && <p role="status" className="absolute inset-0 flex items-center justify-center bg-[var(--surface)] text-xs text-[var(--muted)]">{t("다시 그리는 중…")}</p>}
              </div>
            )}
            {phase === "check" && key !== "front" && (
              <div className="flex flex-col gap-2 sm:flex-row">
                <Button type="button" size="lg" variant="outline" className="px-2 sm:flex-1" disabled={!!busy || retries < 1} aria-label={t("{0} 다시 만들기", t(LABELS[key]))} onClick={() => void redraw(key)}>{t("다시 만들기")}</Button>
                <label className={`flex h-10 cursor-pointer items-center justify-center rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 text-sm font-medium focus-within:ring-2 focus-within:ring-[var(--accent)]/50 hover:bg-[var(--surface-2)] sm:flex-1 ${busy ? "pointer-events-none opacity-50" : ""}`}>
                  <input type="file" className="sr-only" disabled={!!busy} accept={ALLOWED_MIME.join(",")} aria-label={t("{0} 직접 올리기", t(LABELS[key]))} onChange={(event) => { const [file] = acceptedImages(event.target.files); if (file) set(key, file); event.target.value = ""; }} />{t("직접 올리기")}
                </label>
              </div>
            )}
          </div>
        ))}
      </div>
      {phase === "check" ? <p className="mt-4 rounded-md bg-[var(--surface-2)] p-3 text-xs">{retries > 0 ? t("다시 만들기는 {0}번 더 할 수 있어요. 횟수를 쓰지 않아요.", retries) : t("다시 만들기를 모두 썼어요. 마음에 들지 않으면 그림을 직접 올려 주세요.")}</p> : (
        <div className="mt-6 space-y-2"><Label htmlFor="import-name">{t("이름")}</Label><Input id="import-name" value={name} maxLength={NAME_MAX} onChange={(event) => { setName(event.target.value); setError(""); }} placeholder={t("캐릭터 이름")} className="h-10" />
          <HourlyUsage kind={complete ? "character" : "generation"} /></div>
      )}
      <p role="alert" className="mt-3 text-sm text-[var(--danger)]">{t(error)}</p>
      <div className="mt-6 flex justify-between gap-3">
        {phase === "form" ? <Button type="button" size="lg" variant="outline" disabled={!!busy} onClick={onBack}>{t("이전")}</Button> : <span />}
        {phase === "form"
          ? <Button type="button" size="lg" disabled={!!busy} onClick={() => void register()}>{busy ? t("등록 중…") : complete ? t("캐릭터 등록") : t("옆·뒤 만들기 · {0}", t(cost))}</Button>
          : <Button type="button" size="lg" disabled={!!busy} onClick={() => void confirm()}>{busy === "save" ? t("등록 중…") : t("맞아요, 이대로 등록")}</Button>}
      </div>
    </div>
  );
}
