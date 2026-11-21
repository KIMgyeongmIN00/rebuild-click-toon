"use client";

import { useEffect, useRef, useState } from "react";
import { parsePhotoAnalysis, type PhotoAnalysis, type PhotoSceneChoice } from "@/lib/pose/photo-scene";
import { FRIENDLY, FriendlyError, friendlyMessage, friendlyResponseError } from "@/lib/ui/friendly-error";
import type { CharacterWithUrls } from "@/types/character";
import { HourlyUsage } from "./hourly-usage";
import { PhotoPoseReview } from "./photo-pose-review";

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

/**
 * Uploads a photo, then opens the person and character review. Applying from
 * the review replaces the scene in one step. No image bytes are passed to
 * callbacks or persisted: the review's photo is a local object URL that is
 * revoked when it closes.
 */
type ReferencePosePanelProps = {
  authenticated: boolean;
  characters: CharacterWithUrls[];
  /** Characters on the scene's current figures, in order. */
  currentCharacterIds: (string | null)[];
  onApply: (result: PhotoPoseApply) => boolean;
};

export function ReferencePosePanel(props: ReferencePosePanelProps) {
  if (!props.authenticated) {
    return <p className="text-xs text-[var(--muted)]">사진으로 자세를 가져오려면 로그인해 주세요.</p>;
  }
  return <AuthenticatedReferencePosePanel {...props} />;
}

type Review = { analysis: PhotoAnalysis; photoUrl: string; imageAspect: number };

function AuthenticatedReferencePosePanel({ characters, currentCharacterIds, onApply }: ReferencePosePanelProps) {
  const [consented, setConsented] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [review, setReview] = useState<Review | null>(null);
  const generation = useRef(0);

  // A pending request must not open a dialog after the panel is gone.
  useEffect(() => () => { generation.current += 1; }, []);
  useEffect(() => () => { if (review) URL.revokeObjectURL(review.photoUrl); }, [review]);

  async function analyze(file: File) {
    const request = ++generation.current;
    setMessage("");
    setReview(null);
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
      setReview({ analysis, photoUrl: URL.createObjectURL(upload.blob), imageAspect: upload.aspect });
    } catch (error) {
      if (request === generation.current) setMessage(friendlyMessage(error, FRIENDLY.poseBusy));
    } finally {
      if (request === generation.current) setBusy(false);
    }
  }

  return (
    <div className="space-y-3 text-xs">
      <HourlyUsage kind="reference" />
      <p className="leading-relaxed text-[var(--muted)]">
        선택한 사진은 자세 분석을 위해 클릭툰 서버를 거쳐 OpenAI로 전송됩니다. 전송 전에 크기를 줄이고 위치 정보 같은 사진 정보(EXIF)를 지운 사본만 보냅니다.
        클릭툰은 사진을 저장하지 않으며, 전송된 사진에는 OpenAI의 데이터 처리 정책이 적용됩니다.
        사진 속 최대 두 사람의 대략적인 자세를 가져오며, 가려진 부위는 AI가 추론해 채우므로 실제와 다를 수 있습니다.
      </p>
      <label className="flex items-start gap-2 leading-relaxed">
        <input type="checkbox" checked={consented} onChange={(event) => setConsented(event.target.checked)} disabled={busy} />
        <span>위 처리 방식을 확인했고 이 사진을 사용할 권리가 있습니다.</span>
      </label>
      <input
        type="file"
        accept="image/jpeg,image/png,image/webp"
        disabled={!consented || busy}
        aria-label="자세를 가져올 사진 선택"
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) void analyze(file);
        }}
        className="block w-full text-xs text-[var(--muted)] file:mr-2 file:rounded-md file:border-0 file:bg-[var(--surface-2)] file:px-3 file:py-2 file:text-[var(--foreground)] disabled:opacity-50"
      />
      {busy && <p role="status" className="text-[var(--muted)]">사진에서 인물과 자세를 찾고 있어요. 20~30초 정도 걸려요.</p>}
      {message && <p role="status" className="leading-relaxed text-[var(--muted)]">{message}</p>}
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
            setMessage(applied ? "사진 속 자세를 장면에 적용했어요." : FRIENDLY.poseApplyFailed);
          }}
        />
      )}
    </div>
  );
}
