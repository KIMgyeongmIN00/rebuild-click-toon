"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ImagePlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { parsePhotoAnalysis, type PhotoAnalysis, type PhotoSceneChoice } from "@/lib/pose/photo-scene";
import { FRIENDLY, FriendlyError, friendlyMessage, friendlyResponseError } from "@/lib/ui/friendly-error";
import type { CharacterWithUrls } from "@/types/character";
import { HourlyUsage } from "./hourly-usage";
import { PhotoPoseReview } from "./photo-pose-review";
import { BusyOverlay } from "./busy-overlay";

/** What the review dialog hands back for the parent to build the scene. */
export type PhotoPoseApply = { analysis: PhotoAnalysis; choices: PhotoSceneChoice[]; imageAspect: number };

const MAX_BYTES = 10 * 1024 * 1024;
const MAX_PIXELS = 16_000_000;
const MAX_SIDE = 4096;
/** The upload is a re-encoded copy: long side at most this many pixels. */
const UPLOAD_SIDE = 2048;
/** Must match the server limit in app/api/reference-pose/route.ts. */
const SERVER_MAX_BYTES = 4 * 1024 * 1024;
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

/** Per-user preferences, kept in this browser only. */
const skipKey = (userId: string) => `clicktoon:photo-intro-skip:${userId}`;
const consentKey = (userId: string) => `clicktoon:photo-consent:${userId}`;
function readFlag(key: string): boolean {
  try { return window.localStorage.getItem(key) === "1"; } catch { return false; }
}
function writeFlag(key: string, value: boolean) {
  try { if (value) window.localStorage.setItem(key, "1"); else window.localStorage.removeItem(key); } catch { /* storage blocked: the choice lasts for this visit */ }
}

/** First image file in a drop or paste, if any. */
export function imageFileFrom(data: DataTransfer | null): File | null {
  if (!data) return null;
  for (const file of Array.from(data.files)) if (file.type.startsWith("image/")) return file;
  for (const item of Array.from(data.items ?? [])) {
    if (item.kind === "file" && item.type.startsWith("image/")) return item.getAsFile();
  }
  return null;
}

type PhotoPoseFlowProps = {
  /** null while the session is still being checked. */
  authenticated: boolean | null;
  userId: string | null;
  characters: CharacterWithUrls[];
  /** Characters on the scene's current figures, in order. */
  currentCharacterIds: (string | null)[];
  request: PhotoPoseRequest | null;
  onApply: (result: PhotoPoseApply) => boolean;
};

type Review = { analysis: PhotoAnalysis; photoUrl: string; imageAspect: number };

/**
 * The photo flow: 1-1 upload popup, then the 1-2 person and character review.
 * The upload popup opens on entry unless the user turned that off, and again
 * from the canvas photo button or a dropped or pasted image. A photo with no
 * person keeps the user on the upload popup. No image bytes are persisted: the
 * review's photo is a local object URL revoked when it closes.
 */
export function PhotoPoseFlow({ authenticated, userId, characters, currentCharacterIds, request, onApply }: PhotoPoseFlowProps) {
  const [open, setOpen] = useState(false);
  const [skipIntro, setSkipIntro] = useState(false);
  const [consented, setConsented] = useState(false);
  const [staged, setStaged] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [dragging, setDragging] = useState(false);
  const [review, setReview] = useState<Review | null>(null);
  // The finished analysis waits behind the wait screen until the user moves on,
  // so the wait game is never cut off; a failure waits the same way.
  const [ready, setReady] = useState<Review | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const generation = useRef(0);
  const autoOpened = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDivElement>(null);

  useEffect(() => () => { generation.current += 1; }, []);
  useEffect(() => () => { if (review) URL.revokeObjectURL(review.photoUrl); }, [review]);

  // Entry: open once per visit for a signed-in user who has not turned it off.
  useEffect(() => {
    if (!authenticated || !userId || autoOpened.current) return;
    autoOpened.current = true;
    const skip = readFlag(skipKey(userId));
    setSkipIntro(skip);
    setConsented(readFlag(consentKey(userId)));
    if (!skip) setOpen(true);
  }, [authenticated, userId]);

  const analyze = useCallback(async (file: File) => {
    const request = ++generation.current;
    setMessage("");
    if (!SUPPORTED_TYPES.has(file.type) || file.size > MAX_BYTES || file.size === 0) {
      setMessage(FRIENDLY.poseFileType);
      return;
    }
    setBusy(true);
    try {
      if (!(await hasValidSignature(file))) throw new FriendlyError(FRIENDLY.poseUnreadable);
      // A browser that cannot decode the file throws a DOMException here.
      const upload = await prepareUpload(file).catch((error: unknown) => {
        throw error instanceof FriendlyError ? error : new FriendlyError(FRIENDLY.poseUnreadable);
      });
      if (request !== generation.current) return;
      const form = new FormData();
      form.append("image", upload.blob, "reference.jpg");
      const response = await fetch("/api/reference-pose", { method: "POST", body: form });
      window.dispatchEvent(new Event("clicktoon:hourly-usage"));
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new FriendlyError(friendlyResponseError("pose", response.status));
      if (request !== generation.current) return;
      let analysis: PhotoAnalysis;
      try {
        analysis = parsePhotoAnalysis(data);
      } catch {
        throw new FriendlyError(FRIENDLY.poseApplyFailed);
      }
      setReady({ analysis, photoUrl: URL.createObjectURL(upload.blob), imageAspect: upload.aspect });
    } catch (error) {
      // Errors, including "no person found", lead back to the upload popup.
      if (request === generation.current) setFailure(friendlyMessage(error, FRIENDLY.poseBusy));
    } finally {
      if (request === generation.current) setBusy(false);
    }
  }, []);

  // Without consent a file waits; checking the box starts it.
  // A new photo is only staged: the user checks the preview, then starts the analysis.
  const take = useCallback((file: File) => {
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
  }, []);

  useEffect(() => {
    if (!open) return;
    dialog.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") close(); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, close]);

  return (
    <>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(16,16,20,0.62)] p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}>
          <div ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="photo-upload-title" className="relative w-full max-w-lg space-y-4 rounded-2xl bg-[var(--background)] p-5 shadow-xl outline-none">
            <button type="button" onClick={close} aria-label="닫기" className="absolute right-3 top-3 rounded-md p-1.5 text-[var(--muted)] hover:text-[var(--foreground)]"><X size={18} /></button>
            <div className="space-y-1 pr-8">
              <h2 id="photo-upload-title" className="text-base font-semibold">사진에서 자세 가져오기</h2>
              <p className="text-xs leading-relaxed text-[var(--muted)]">따라 하고 싶은 사진을 올리면 인물의 자세와 카메라 구도를 3D 장면으로 옮겨 드려요.</p>
            </div>
            {authenticated ? <>
              <div
                role="button" tabIndex={0} aria-disabled={busy}
                onClick={() => { if (!busy) fileInput.current?.click(); }}
                onKeyDown={(event) => { if (!busy && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); fileInput.current?.click(); } }}
                onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
                onDragLeave={() => setDragging(false)}
                onDrop={(event) => { event.preventDefault(); setDragging(false); const file = imageFileFrom(event.dataTransfer); if (file && !busy) take(file); }}
                className={`flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-8 text-center transition ${dragging ? "border-[var(--accent)] bg-[var(--accent)]/5" : "border-[var(--border)] hover:border-[var(--accent)]/60"} ${busy ? "cursor-wait opacity-70" : "cursor-pointer"}`}
              >
                {staged && previewUrl ? <>
                  {/* eslint-disable-next-line @next/next/no-img-element -- a local object URL, nothing is uploaded yet */}
                  <img src={previewUrl} alt="올릴 사진 미리보기" className="max-h-56 max-w-full rounded-lg object-contain" />
                  <p className="text-xs text-[var(--muted)]"><span className="font-medium text-[var(--foreground)]">{staged.name || "붙여 넣은 사진"}</span> · 다른 사진으로 바꾸려면 누르거나 끌어다 놓으세요</p>
                </> : <>
                  <ImagePlus size={28} className="text-[var(--accent)]" aria-hidden="true" />
                  <p className="text-sm">사진을 끌어다 놓거나 <span className="font-medium text-[var(--accent)]">눌러서 선택</span>하세요<br /><span className="text-xs text-[var(--muted)]">복사한 사진은 Ctrl+V로 붙여 넣을 수 있어요</span></p>
                  <p className="text-[11px] text-[var(--muted)]">JPG·PNG·WebP, 10MB 이하 · 1~2명 · 일러스트도 가능</p>
                </>}
              </div>
              <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" aria-label="자세를 가져올 사진 선택"
                onChange={(event) => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; if (file) take(file); }} />
              {message && <p role="alert" className="rounded-lg bg-[var(--surface-2)] px-3 py-2 text-xs leading-relaxed">{message}</p>}
              <HourlyUsage kind="reference" />
              <p className="text-[11px] leading-relaxed text-[var(--muted)]">
                올린 사진은 자세 추출에만 쓰이며 24시간 이내에 삭제됩니다. 분석을 위해 클릭툰 서버를 거쳐 OpenAI로 전송되고, 전송 전에 크기를 줄이고 위치 정보 같은 사진 정보(EXIF)를 지운 사본만 보냅니다.
                전송된 사진에는 OpenAI의 데이터 처리 정책이 적용됩니다. 가려진 부위는 AI가 추론해 채우므로 실제와 다를 수 있습니다.
              </p>
              <label className="flex items-start gap-2 text-xs leading-relaxed">
                <input type="checkbox" checked={consented} disabled={busy} onChange={(event) => {
                  const next = event.target.checked;
                  setConsented(next);
                  if (userId) writeFlag(consentKey(userId), next);
                }} />
                <span>위 처리 방식을 확인했고 이 사진을 사용할 권리가 있습니다.</span>
              </label>
              {staged && (
                <div className="flex justify-end gap-2">
                  <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={() => { setStaged(null); setMessage(""); }}>다른 사진 고르기</Button>
                  <Button type="button" size="sm" disabled={busy || !consented} title={consented ? undefined : "위 확인란에 먼저 체크해 주세요"} onClick={() => void analyze(staged)}>이 사진으로 분석하기</Button>
                </div>
              )}
            </> : (
              <div className="space-y-3 rounded-xl bg-[var(--surface-2)] p-4 text-sm">
                <p>사진으로 자세를 가져오려면 로그인해 주세요.</p>
                <Link href="/login?next=/workshop" className="inline-block"><Button type="button" size="sm">로그인하기</Button></Link>
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] pt-4">
              {authenticated && userId ? (
                <label className="flex items-center gap-2 text-xs text-[var(--muted)]">
                  <input type="checkbox" checked={skipIntro} onChange={(event) => { setSkipIntro(event.target.checked); writeFlag(skipKey(userId), event.target.checked); }} />
                  다음부터 이 창 없이 바로 시작
                </label>
              ) : <span />}
              <Button type="button" variant="secondary" size="sm" onClick={close}>건너뛰고 직접 만들기</Button>
            </div>
          </div>
        </div>
      )}
      {(busy || ready || failure) && (
        <BusyOverlay
          title="사진에서 자세를 찾고 있어요"
          detail="인물과 관절을 살펴보고 있어요"
          expected="보통 20~30초"
          finish={ready ? {
            tone: "done",
            title: `사진에서 ${ready.analysis.people.length}명을 찾았어요!`,
            action: <Button type="button" onClick={() => { setOpen(false); setReview(ready); setReady(null); }}>인물 확인하러 가기</Button>,
          } : failure ? {
            tone: "failed",
            title: "사진을 분석하지 못했어요",
            message: failure,
            action: <Button type="button" variant="secondary" onClick={() => { setMessage(failure); setFailure(null); }}>다른 사진 올리기</Button>,
          } : null}
          actions={<Button type="button" variant="secondary" size="sm" onClick={() => { generation.current += 1; setBusy(false); setMessage("분석을 취소했어요. 다른 사진을 올려 주세요."); }}>분석 취소</Button>}
        />
      )}
      {review && (
        <PhotoPoseReview
          analysis={review.analysis}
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
