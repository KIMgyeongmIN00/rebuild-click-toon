"use client";

import { useT } from "@/lib/i18n/client";
import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { ImagePlus } from "lucide-react";
import { browserSupabase } from "@/lib/supabase/browser";
import { hasPhotoConsent } from "@/lib/legal/agreements";
import { Button, ButtonLink } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { imageFileFrom } from "@/lib/ui/image-file";
import { withTimeout } from "@/lib/ui/with-timeout";
import { parsePhotoAnalysis, type PhotoAnalysis, type PhotoSceneChoice } from "@/lib/pose/photo-scene";
import { FRIENDLY, FriendlyError, friendlyMessage, friendlyResponseError } from "@/lib/ui/friendly-error";
import type { CharacterWithUrls } from "@/types/character";
import { HourlyUsage } from "./hourly-usage";
import { FEEDBACK_ID_HEADER } from "@/lib/ui/result-feedback";
import { BusyOverlay } from "./busy-overlay";

// The review draws 3D figures. The upload popup must not wait for that code: it is
// fetched while the photo is analyzed (20-30s), so it is ready when the review opens.
const loadReview = () => import("./photo-pose-review").then((module) => module.PhotoPoseReview);
const PhotoPoseReview = dynamic(loadReview, { ssr: false });

/** What the review dialog hands back for the parent to build the scene. */
export type PhotoPoseApply = { analysis: PhotoAnalysis; choices: PhotoSceneChoice[]; imageAspect: number };

const MAX_BYTES = 10 * 1024 * 1024;
const MAX_PIXELS = 16_000_000;
const MAX_SIDE = 4096;
/** The upload is a re-encoded copy: long side at most this many pixels. */
const UPLOAD_SIDE = 2048;
/** Must match the server limit in app/api/reference-pose/route.ts. */
const SERVER_MAX_BYTES = 4 * 1024 * 1024;
/** The wait screen has no cancel button, so the analysis gives up after this (usually 20~30s). */
const ANALYSIS_TIMEOUT_MS = 120_000;
const SUPPORTED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

async function hasValidSignature(file: File): Promise<boolean> {
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  if (file.type === "image/jpeg") return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (file.type === "image/png") return [137, 80, 78, 71, 13, 10, 26, 10].every((byte, index) => bytes[index] === byte);
  if (file.type === "image/webp") return [82, 73, 70, 70].every((byte, index) => bytes[index] === byte) && [87, 69, 66, 80].every((byte, index) => bytes[index + 8] === byte);
  return false;
}

/**
 * Re-draws the image and encodes a JPEG copy. Applies the EXIF orientation,
 * drops all metadata (location, device) and shrinks large photos so they fit
 * the server limit. Transparent areas become white.
 */
async function prepareUpload(file: File): Promise<{ blob: Blob; aspect: number }> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    if (bitmap.width > MAX_SIDE || bitmap.height > MAX_SIDE || bitmap.width * bitmap.height > MAX_PIXELS) {
      throw new FriendlyError(FRIENDLY.poseTooLarge);
    }
    const scale = Math.min(1, UPLOAD_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new FriendlyError(FRIENDLY.poseUnreadable);
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
    if (!blob) throw new FriendlyError(FRIENDLY.poseUnreadable);
    if (blob.size > SERVER_MAX_BYTES) throw new FriendlyError(FRIENDLY.poseTooLarge);
    return { blob, aspect: canvas.width / canvas.height };
  } finally {
    bitmap.close();
  }
}

/** A request to open the photo popup, optionally with a dropped or pasted file. */
export type PhotoPoseRequest = { id: string; file?: File };

/**
 * Whether this browser has already seen (and closed) the entry popup, per user.
 * The older "skip" flag from the removed checkbox counts as seen.
 */
const seenKey = (userId: string) => `clicktoon:photo-intro-seen:${userId}`;
const legacySkipKey = (userId: string) => `clicktoon:photo-intro-skip:${userId}`;
function introSeen(userId: string): boolean {
  try { return window.localStorage.getItem(seenKey(userId)) === "1" || window.localStorage.getItem(legacySkipKey(userId)) === "1"; } catch { return false; }
}
function markIntroSeen(userId: string) {
  try { window.localStorage.setItem(seenKey(userId), "1"); } catch { /* storage blocked: it opens again next visit */ }
}

type PhotoPoseFlowProps = {
  /** null while the session is still being checked. */
  authenticated: boolean | null;
  userId: string | null;
  characters: CharacterWithUrls[];
  /** Characters on the scene's current figures, in order. */
  currentCharacterIds: (string | null)[];
  request: PhotoPoseRequest | null;
  /** Arrived with a composition (e.g. the home feed's "이 구도로 만들기"): do not open on entry. */
  suppressIntro?: boolean;
  onApply: (result: PhotoPoseApply) => boolean;
  /** The entry popup is not up (never opened, or closed). */
  onEntryClear?: (clear: boolean) => void;
};

/** `feedbackId`: the server's record of this analysis for 마음에 들어요/아쉬워요, when it kept one. */
type Review = { analysis: PhotoAnalysis; photoUrl: string; imageAspect: number; feedbackId: string | null };

/**
 * The photo flow: 1-1 upload popup, then the 1-2 person and character review.
 * The upload popup opens by itself only on the first workshop visit; once it
 * has been closed it opens only from the canvas photo button or a dropped or
 * pasted image. A photo with no
 * person keeps the user on the upload popup. No image bytes are persisted: the
 * review's photo is a local object URL revoked when it closes.
 */
export function PhotoPoseFlow({ authenticated, userId, characters, currentCharacterIds, request, suppressIntro = false, onApply, onEntryClear }: PhotoPoseFlowProps) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [staged, setStaged] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [dragging, setDragging] = useState(false);
  const [review, setReview] = useState<Review | null>(null);
  // Photo processing consent (optional at sign-up): null while unknown, asked here before the first upload.
  const [photoConsent, setPhotoConsent] = useState<boolean | null>(null);
  const [consentChecked, setConsentChecked] = useState(false);
  // The finished analysis waits behind the wait screen until the user moves on,
  // so the wait game is never cut off; a failure waits the same way.
  const [ready, setReady] = useState<Review | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const generation = useRef(0);
  // From the press until the analysis ends or the question is declined: one at a time.
  const startingRef = useRef(false);
  const { confirm, dialog: confirmDialog } = useConfirm();
  const autoOpened = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDivElement>(null);

  useEffect(() => () => { generation.current += 1; }, []);
  useEffect(() => () => { if (review) URL.revokeObjectURL(review.photoUrl); }, [review]);

  // Entry: open by itself only until it has been closed once in this browser.
  // Visitors who are not signed in see it too, with a sign-up button in place
  // of the upload area.
  const owner = authenticated ? userId : authenticated === false ? "guest" : null;
  useEffect(() => {
    if (!owner || autoOpened.current) return;
    autoOpened.current = true;
    if (!suppressIntro && !introSeen(owner)) setOpen(true);
  }, [owner, suppressIntro]);
  useEffect(() => { onEntryClear?.(!!owner && (suppressIntro || introSeen(owner)) && !open); }, [owner, suppressIntro, open, onEntryClear]);

  useEffect(() => {
    if (!open || !authenticated || photoConsent !== null) return;
    void browserSupabase().auth.getUser().then(({ data }) => setPhotoConsent(hasPhotoConsent(data.user?.user_metadata)));
  }, [open, authenticated, photoConsent]);

  const analyze = useCallback(async (file: File) => {
    if (startingRef.current) return;
    setMessage("");
    if (photoConsent === false && !consentChecked) { setMessage(FRIENDLY.photoConsentCheck); return; }
    if (!SUPPORTED_TYPES.has(file.type) || file.size > MAX_BYTES || file.size === 0) {
      setMessage(FRIENDLY.poseFileType);
      return;
    }
    startingRef.current = true;
    const request = ++generation.current;
    try {
      // Asked before anything is sent or saved: cancelling leaves no request.
      if (!(await confirm({ title: t("사진을 분석하시겠습니까?"), description: t("AI가 사진에서 인물의 자세를 찾아요."), confirmLabel: t("분석하기") }))) return;
      if (photoConsent === false) {
        const supabase = browserSupabase();
        const { data } = await supabase.auth.getUser();
        const agreements = { ...(data.user?.user_metadata?.agreements ?? {}), photo: true };
        const saved = await supabase.auth.updateUser({ data: { agreements, photo_agreed_at: new Date().toISOString() } });
        if (saved.error) { setMessage(FRIENDLY.consentSave); return; }
        await supabase.auth.refreshSession();
        setPhotoConsent(true);
      }
      // The popup may have been closed meanwhile; no wait screen then.
      if (request !== generation.current) return;
      setBusy(true);
      void loadReview().catch(() => undefined);
      if (!(await hasValidSignature(file))) throw new FriendlyError(FRIENDLY.poseUnreadable);
      // A browser that cannot decode the file throws a DOMException here.
      const upload = await prepareUpload(file).catch((error: unknown) => {
        throw error instanceof FriendlyError ? error : new FriendlyError(FRIENDLY.poseUnreadable);
      });
      if (request !== generation.current) return;
      const form = new FormData();
      form.append("image", upload.blob, "reference.jpg");
      const { response, data, feedbackId } = await withTimeout(ANALYSIS_TIMEOUT_MS, FRIENDLY.poseTimedOut, async (signal) => {
        const response = await fetch("/api/reference-pose", { method: "POST", body: form, signal });
        window.dispatchEvent(new Event("clicktoon:hourly-usage"));
        return { response, data: await response.json().catch(() => ({})), feedbackId: response.headers.get(FEEDBACK_ID_HEADER) };
      });
      if (!response.ok) throw new FriendlyError(friendlyResponseError("pose", response.status));
      if (request !== generation.current) return;
      let analysis: PhotoAnalysis;
      try {
        analysis = parsePhotoAnalysis(data);
      } catch {
        throw new FriendlyError(FRIENDLY.poseApplyFailed);
      }
      setReady({ analysis, photoUrl: URL.createObjectURL(upload.blob), imageAspect: upload.aspect, feedbackId });
    } catch (error) {
      // Errors, including "no person found", lead back to the upload popup.
      if (request === generation.current) setFailure(friendlyMessage(error, FRIENDLY.poseBusy));
    } finally {
      startingRef.current = false;
      if (request === generation.current) setBusy(false);
    }
  }, [photoConsent, consentChecked, confirm, t]);

  // Without consent a file waits; checking the box starts it.
  // A new photo is only staged: the user checks the preview, then starts the analysis.
  const take = useCallback((file: File) => {
    // The photo being asked about or analyzed is not swapped underneath.
    if (startingRef.current) return;
    setOpen(true);
    setReview(null);
    if (!SUPPORTED_TYPES.has(file.type) || file.size > MAX_BYTES || file.size === 0) {
      setStaged(null);
      setMessage(FRIENDLY.poseFileType);
      return;
    }
    setStaged(file);
    setMessage("");
  }, []);

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!staged) { setPreviewUrl(null); return; }
    const url = URL.createObjectURL(staged);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [staged]);

  const handled = useRef<string | null>(null);
  useEffect(() => {
    if (!request || handled.current === request.id) return;
    handled.current = request.id;
    if (busy || ready || failure) return;
    if (request.file && authenticated) take(request.file);
    else { setOpen(true); setReview(null); }
  }, [request, authenticated, busy, ready, failure, take]);

  // Ctrl+V while the popup is open. The page's own paste handler stands
  // aside whenever a dialog is open, so this is the only one that runs.
  useEffect(() => {
    if (!open || !authenticated || busy || ready || failure) return;
    const onPaste = (event: ClipboardEvent) => {
      const file = imageFileFrom(event.clipboardData);
      if (!file) return;
      event.preventDefault();
      take(file);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [open, authenticated, busy, ready, failure, take]);

  const close = useCallback(() => {
    generation.current += 1;
    setBusy(false);
    setOpen(false);
    setStaged(null);
    setMessage("");
    if (owner) markIntroSeen(owner);
  }, [owner]);

  useEffect(() => {
    if (!open) return;
    dialog.current?.focus();
  }, [open]);
  // Behind the wait screen Escape does nothing: an analysis cannot be cancelled.
  const waiting = busy || !!ready || !!failure;
  useEffect(() => {
    if (!open || waiting) return;
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") close(); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, waiting, close]);

  return (
    <>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--backdrop)] p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}>
          <div ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="photo-upload-title" className="relative flex max-h-full w-full max-w-3xl flex-col overflow-hidden rounded-xl bg-[var(--background)] shadow-xl outline-none">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border)] px-5 py-4">
              <div className="space-y-2">
                <ol className="flex items-center gap-2 text-xs" aria-label={t("진행 단계")}>
                  <li aria-current="step" className="flex items-center gap-1 font-semibold text-[var(--accent)]"><span className="flex h-5 w-5 items-center justify-center rounded-full bg-[var(--accent)] text-[10px] text-[var(--accent-fg)]">1</span>{t("사진 올리기")}</li>
                  <li aria-hidden="true" className="h-px w-6 bg-[var(--border)]" />
                  <li className="flex items-center gap-1 text-[var(--muted)]"><span className="flex h-5 w-5 items-center justify-center rounded-full bg-[var(--surface-2)] text-[10px]">2</span>{t("인물 · 캐릭터 확인")}</li>
                </ol>
                <h2 id="photo-upload-title" className="text-base font-semibold">{t("사진에서 자세 가져오기")}</h2>
              </div>
              <Button type="button" variant="ghost" size="sm" onClick={close}>{t("건너뛰고 직접 만들기")}</Button>
            </div>
            <div className="grid min-h-0 gap-5 overflow-y-auto p-5 sm:grid-cols-[minmax(0,1fr)_230px]">
              <div className="space-y-3">
                {authenticated ? <>
                  <div
                    role="button" tabIndex={0} aria-disabled={busy}
                    onClick={() => { if (!busy) fileInput.current?.click(); }}
                    onKeyDown={(event) => { if (!busy && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); fileInput.current?.click(); } }}
                    onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
                    onDragLeave={() => setDragging(false)}
                    onDrop={(event) => { event.preventDefault(); setDragging(false); const file = imageFileFrom(event.dataTransfer); if (file && !busy) take(file); }}
                    className={`flex min-h-[260px] flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed px-4 py-8 text-center transition ${dragging ? "border-[var(--accent)] bg-[var(--accent)]/5" : "border-[var(--border)] hover:border-[var(--accent)]/60"} ${busy ? "cursor-wait opacity-70" : "cursor-pointer"}`}
                  >
                    {staged && previewUrl ? <>
                      {/* eslint-disable-next-line @next/next/no-img-element -- a local object URL, nothing is uploaded yet */}
                      <img src={previewUrl} alt={t("올릴 사진 미리보기")} className="max-h-56 max-w-full rounded-lg object-contain" />
                      <p className="text-xs text-[var(--muted)]"><span className="font-medium text-[var(--foreground)]">{staged.name || t("붙여 넣은 사진")}</span> {t("· 다른 사진으로 바꾸려면 누르거나 끌어다 놓으세요")}</p>
                    </> : <>
                      <ImagePlus size={32} className="text-[var(--accent)]" aria-hidden="true" />
                      <p className="text-sm">{t("사진을 끌어다 놓거나")} <span className="font-medium text-[var(--accent)]">{t("눌러서 선택")}</span>{t("하세요")}</p>
                      <p className="text-xs text-[var(--muted)]">{t("복사한 사진은 Ctrl+V로 붙여 넣을 수 있어요 · JPG·PNG·WebP, 10MB 이하")}</p>
                    </>}
                  </div>
                  <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" aria-label={t("자세를 가져올 사진 선택")}
                    onChange={(event) => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; if (file) take(file); }} />
                  {message && <p role="alert" className="rounded-lg bg-[var(--surface-2)] px-3 py-2 text-xs leading-relaxed">{t(message)}</p>}
                  {photoConsent === false && (
                    <label className="flex items-start gap-2 rounded-lg bg-[var(--surface-2)] px-3 py-2 text-xs leading-relaxed">
                      <input type="checkbox" checked={consentChecked} onChange={(event) => setConsentChecked(event.target.checked)} />
                      <span>{t("(필수) 사진이 자세 분석을 위해 OpenAI(미국)로 전송되고 24시간 이내에 삭제되는")} <Link href="/policy/photo" target="_blank" className="underline">{t("사진 처리 방식")}</Link>{t("에 동의해요.")}</span>
                    </label>
                  )}
                  {staged && (
                    <div className="flex justify-end gap-2">
                      <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={() => { setStaged(null); setMessage(""); }}>{t("다른 사진 고르기")}</Button>
                      <Button type="button" size="sm" disabled={busy || (photoConsent === false && !consentChecked)} onClick={() => void analyze(staged)}>{t("이 사진으로 분석하기")}</Button>
                    </div>
                  )}
                  <p className="text-[11px] text-[var(--muted)]">
                    {t("올린 사진은 자세 추출에만 쓰이고 24시간 이내에 삭제돼요.")} <Link href="/policy/photo" target="_blank" className="underline underline-offset-2 hover:text-[var(--foreground)]">{t("사진 처리 안내")}</Link>
                  </p>
                </> : (
                  <div className="flex min-h-[260px] flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed border-[var(--border)] px-4 py-8 text-center">
                    <ImagePlus size={32} className="text-[var(--accent)]" aria-hidden="true" />
                    <p className="text-sm">{t("가입하면 사진 한 장으로 자세와 구도를 바로 가져올 수 있어요.")}</p>
                    <ButtonLink href="/signup?next=/workshop" type="button">{t("가입하고 사진으로 자세 가져오기")}</ButtonLink>
                  </div>
                )}
              </div>
              <aside aria-label={t("잘 되는 사진")} className="space-y-3 rounded-lg bg-[var(--surface)] p-4 text-xs">
                <p className="text-sm font-semibold">{t("잘 되는 사진")}</p>
                <ul className="space-y-1 text-[var(--muted)]">
                  <li>{t("· 머리부터 발끝까지 보이는 전신")}</li>
                  <li>{t("· 한 명 또는 두 명")}</li>
                  <li>{t("· 팔다리가 몸에 가리지 않은 자세")}</li>
                  <li>{t("· 일러스트 · 만화 컷도 좋아요")}</li>
                  <li>{t("· 너무 작거나 흐린 사진은 피해 주세요")}</li>
                </ul>
                {authenticated && <div className="border-t border-[var(--border)] pt-3"><HourlyUsage kind="reference" /></div>}
              </aside>
            </div>
            <div className="flex items-center justify-end gap-3 border-t border-[var(--border)] px-5 py-3">
              <Button type="button" variant="secondary" size="sm" onClick={close}>{t("닫기")}</Button>
            </div>
          </div>
        </div>
      )}
      {confirmDialog}
      {waiting && (
        <BusyOverlay
          title={t("사진에서 자세를 찾고 있어요")}
          detail={t("인물과 관절을 살펴보고 있어요")}
          expected={t("보통 20~30초")}
          finish={ready ? {
            tone: "done",
            title: t("사진에서 {0}명을 찾았어요!", ready.analysis.people.length),
            action: <Button type="button" onClick={() => { setOpen(false); setReview(ready); setReady(null); }}>{t("인물 확인하러 가기")}</Button>,
          } : failure ? {
            tone: "failed",
            title: t("사진을 분석하지 못했어요"),
            message: failure,
            action: <Button type="button" variant="secondary" onClick={() => { setMessage(failure); setFailure(null); }}>{t("다른 사진 올리기")}</Button>,
          } : null}
        />
      )}
      {review && (
        <PhotoPoseReview
          analysis={review.analysis}
          feedbackId={review.feedbackId}
          photoUrl={review.photoUrl}
          imageAspect={review.imageAspect}
          characters={characters}
          currentCharacterIds={currentCharacterIds}
          onClose={() => setReview(null)}
          onApply={(choices) => {
            const applied = onApply({ analysis: review.analysis, choices, imageAspect: review.imageAspect });
            setReview(null);
            if (!applied) { setOpen(true); setMessage(FRIENDLY.poseApplyFailed); }
          }}
        />
      )}
    </>
  );
}
