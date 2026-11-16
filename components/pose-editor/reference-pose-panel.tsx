"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { parseUltimateRigPose, type UltimateRigPose } from "@/lib/pose/ultimate-rig";
import { referenceCameraSchema, type ReferenceCamera } from "@/lib/pose/reference-camera";
import { referencePlacementSchema, type ReferencePlacement } from "@/lib/pose/reference-placement";
import { FRIENDLY, FriendlyError, friendlyMessage, friendlyResponseError } from "@/lib/ui/friendly-error";
import { HourlyUsage } from "./hourly-usage";

export type ReferencePoseResult = { pose: UltimateRigPose; camera: ReferenceCamera; placement: ReferencePlacement };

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
async function prepareUpload(file: File): Promise<Blob> {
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
    return blob;
  } finally {
    bitmap.close();
  }
}

/**
 * The parent owns the temporary rig preview and its original-pose snapshot.
 * It must return false when the candidate cannot be converted safely.
 * No image bytes are passed to callbacks or persisted by this component.
 */
type ReferencePosePanelProps = {
  authenticated: boolean;
  /** The selected figure's current pose; limb directions are solved against it. */
  basePose: UltimateRigPose;
  onPreview: (result: ReferencePoseResult) => boolean | Promise<boolean>;
  onApply: () => boolean;
  onCancel: () => void;
};

export function ReferencePosePanel(props: ReferencePosePanelProps) {
  if (!props.authenticated) {
    return <p className="text-xs text-[var(--muted)]">이미지로 포즈를 불러오려면 로그인해 주세요.</p>;
  }
  return <AuthenticatedReferencePosePanel {...props} />;
}

function AuthenticatedReferencePosePanel({
  basePose,
  onPreview,
  onApply,
  onCancel,
}: ReferencePosePanelProps) {
  const [consented, setConsented] = useState(false);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(false);
  const [message, setMessage] = useState("");
  const generation = useRef(0);
  const onCancelRef = useRef(onCancel);

  useEffect(() => { onCancelRef.current = onCancel; }, [onCancel]);
  useEffect(() => () => {
    generation.current += 1;
    onCancelRef.current();
  }, []);

  function cancel() {
    generation.current += 1;
    setBusy(false);
    setPreview(false);
    setMessage("");
    onCancel();
  }

  async function analyze(file: File) {
    const request = ++generation.current;
    setMessage("");
    if (preview) {
      onCancel();
      setPreview(false);
    }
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
      form.append("image", upload, "reference.jpg");
      form.append("pose", JSON.stringify(basePose));
      const response = await fetch("/api/reference-pose", { method: "POST", body: form });
      window.dispatchEvent(new Event("clicktoon:hourly-usage"));
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new FriendlyError(friendlyResponseError("pose", response.status));
      if (request !== generation.current) return;
      let result: ReferencePoseResult;
      try {
        result = { pose: parseUltimateRigPose(data.pose), camera: referenceCameraSchema.parse(data.camera), placement: referencePlacementSchema.parse(data.placement) };
      } catch {
        throw new FriendlyError(FRIENDLY.poseApplyFailed);
      }
      const { placement } = result;
      const accepted = await onPreview(result);
      if (request !== generation.current) return;
      if (!accepted) throw new FriendlyError(FRIENDLY.poseApplyFailed);
      setPreview(true);
      const poseMessage = "AI가 추정한 포즈와 카메라 구도를 확인해 주세요. 가려진 부위는 AI가 추론해 채운 값이라 실제와 다를 수 있습니다.";
      const heightMessage = placement.support === "airborne"
        ? " 공중 자세로 추정해 높이를 조정했어요. 실제 높이는 이미지에서 정확히 알 수 없으니 확인 후 직접 조절해 주세요."
        : placement.support === "grounded" ? " 바닥에 닿은 자세로 추정해 높이를 조정했어요."
        : " 바닥과의 거리를 판단하기 어려워 기존 높이를 유지했어요.";
      setMessage(poseMessage + heightMessage);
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
        선택한 이미지는 포즈 분석을 위해 클릭툰 서버를 거쳐 OpenAI로 전송됩니다. 전송 전에 크기를 줄이고 위치 정보 같은 사진 정보(EXIF)를 지운 사본만 보냅니다.
        클릭툰은 이미지를 저장하지 않으며, 전송된 이미지에는 OpenAI의 데이터 처리 정책이 적용됩니다.
        한 사람의 대략적인 포즈만 지원하며, 가려진 부위는 AI가 추론해 채우므로 실제와 다를 수 있습니다.
      </p>
      <label className="flex items-start gap-2 leading-relaxed">
        <input type="checkbox" checked={consented} onChange={(event) => setConsented(event.target.checked)} disabled={busy} />
        <span>위 처리 방식을 확인했고 이 이미지를 사용할 권리가 있습니다.</span>
      </label>
      <input
        type="file"
        accept="image/jpeg,image/png,image/webp"
        disabled={!consented || busy}
        aria-label="포즈를 분석할 이미지 선택"
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) void analyze(file);
        }}
        className="block w-full text-xs text-[var(--muted)] file:mr-2 file:rounded-md file:border-0 file:bg-[var(--surface-2)] file:px-3 file:py-2 file:text-[var(--foreground)] disabled:opacity-50"
      />
      {busy && <p role="status" className="text-[var(--muted)]">이미지에서 포즈를 분석하고 있어요. 20초 정도 걸려요.</p>}
      {message && <p role="status" className="leading-relaxed text-[var(--muted)]">{message}</p>}
      {(preview || busy) && (
        <div className="flex gap-2">
          {preview && <Button type="button" size="sm" onClick={() => {
            const applied = onApply();
            setPreview(false);
            setMessage(applied ? "포즈를 적용했어요." : "포즈가 변경되어 다시 분석해 주세요.");
          }}>포즈 적용</Button>}
          <Button type="button" size="sm" variant="secondary" onClick={cancel}>취소</Button>
        </div>
      )}
    </div>
  );
}
