"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { parseUltimateRigPose, type UltimateRigPose } from "@/lib/pose/ultimate-rig";
import { referenceCameraSchema, type ReferenceCamera } from "@/lib/pose/reference-camera";
import { referencePlacementSchema, type ReferencePlacement } from "@/lib/pose/reference-placement";
import { HourlyUsage } from "./hourly-usage";

type Landmark = { x: number; y: number; z: number; visibility: number };

export type ReferencePoseLandmarks = {
  /** MediaPipe coordinates, normalized relative to the input image. */
  landmarks: Landmark[];
  /** MediaPipe estimated 3D world coordinates; not measured depth. */
  worldLandmarks: Landmark[];
};

const MAX_BYTES = 10 * 1024 * 1024;
const MAX_PIXELS = 16_000_000;
const MAX_SIDE = 4096;
const WASM_URL = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.17/wasm";
const MODEL_URL = "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task";
const SUPPORTED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const IMPORTANT_POINTS = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];

async function hasValidSignature(file: File): Promise<boolean> {
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  if (file.type === "image/jpeg") return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (file.type === "image/png") return [137, 80, 78, 71, 13, 10, 26, 10].every((byte, index) => bytes[index] === byte);
  if (file.type === "image/webp") return [82, 73, 70, 70].every((byte, index) => bytes[index] === byte) && [87, 69, 66, 80].every((byte, index) => bytes[index + 8] === byte);
  return false;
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
  onPreview: (result: ReferencePoseLandmarks | { pose: UltimateRigPose; camera: ReferenceCamera; placement: ReferencePlacement }) => boolean | Promise<boolean>;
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
      setMessage("10MB 이하의 JPEG, PNG 또는 WebP 이미지를 선택해 주세요.");
      return;
    }

    setBusy(true);
    let bitmap: ImageBitmap | undefined;
    let detector: import("@mediapipe/tasks-vision").PoseLandmarker | undefined;
    try {
      if (!(await hasValidSignature(file))) throw new Error("이미지 형식을 확인할 수 없습니다.");
      if (process.env.NODE_ENV === "development") {
        if (file.size > 4 * 1024 * 1024) throw new Error("4MB 이하의 이미지를 선택해 주세요.");
        const form = new FormData();
        form.append("image", file);
        form.append("pose", JSON.stringify(basePose));
        const response = await fetch("/api/reference-pose", { method: "POST", body: form });
        window.dispatchEvent(new Event("clicktoon:hourly-usage"));
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "이미지 분석에 실패했습니다.");
        if (request !== generation.current) return;
        const placement = referencePlacementSchema.parse(data.placement);
        const accepted = await onPreview({ pose: parseUltimateRigPose(data.pose), camera: referenceCameraSchema.parse(data.camera), placement });
        if (request !== generation.current) return;
        if (!accepted) throw new Error("포즈를 적용하지 못했어요. 다시 분석해 주세요.");
        setPreview(true);
        const poseMessage = "AI가 추정한 포즈와 카메라 구도를 확인해 주세요. 가려진 부위는 AI가 추론해 채운 값이라 실제와 다를 수 있습니다.";
        const heightMessage = placement.support === "airborne"
          ? " 공중 자세로 추정해 높이를 조정했어요. 실제 높이는 이미지에서 정확히 알 수 없으니 확인 후 직접 조절해 주세요."
          : placement.support === "grounded" ? " 바닥에 닿은 자세로 추정해 높이를 조정했어요."
          : " 바닥과의 거리를 판단하기 어려워 기존 높이를 유지했어요.";
        setMessage(poseMessage + heightMessage);
        return;
      }
      bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
      if (bitmap.width > MAX_SIDE || bitmap.height > MAX_SIDE || bitmap.width * bitmap.height > MAX_PIXELS) {
        throw new Error("이미지는 한 변 4096px, 전체 1600만 화소 이하여야 합니다.");
      }
      if (request !== generation.current) return;
      const { FilesetResolver, PoseLandmarker } = await import("@mediapipe/tasks-vision");
      const fileset = await FilesetResolver.forVisionTasks(WASM_URL);
      detector = await PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MODEL_URL, delegate: "CPU" },
        runningMode: "IMAGE",
        numPoses: 2,
      });
      if (request !== generation.current) return;
      const result = detector.detect(bitmap);
      if (result.landmarks.length === 0) throw new Error("인물을 찾지 못했어요. 전신이 잘 보이는 이미지를 선택해 주세요.");
      if (result.landmarks.length > 1) throw new Error("여러 인물이 감지됐어요. 한 사람만 나온 이미지를 선택해 주세요.");
      const landmarks = result.landmarks[0];
      const worldLandmarks = result.worldLandmarks[0];
      if (landmarks.length !== 33 || worldLandmarks?.length !== 33) throw new Error("포즈를 충분히 인식하지 못했어요. 다른 이미지를 선택해 주세요.");
      const accepted = await onPreview({ landmarks, worldLandmarks });
      if (request !== generation.current) return;
      if (!accepted) throw new Error("이 이미지의 포즈를 안전하게 변환하지 못했어요. 기존 포즈는 유지됩니다.");
      setPreview(true);
      setMessage(IMPORTANT_POINTS.some((i) => landmarks[i].visibility < 0.5)
        ? "일부 관절이 가려졌거나 불확실해요. 미리보기를 확인하고 필요한 부분을 직접 조정해 주세요."
        : "미리보기를 확인한 뒤 적용하거나 취소할 수 있어요.");
    } catch (error) {
      if (request === generation.current) setMessage(error instanceof Error ? error.message : "이미지를 분석하지 못했어요. 다시 시도해 주세요.");
    } finally {
      detector?.close();
      bitmap?.close();
      if (request === generation.current) setBusy(false);
    }
  }

  return (
    <div className="space-y-3 text-xs">
      {process.env.NODE_ENV === "development" && <HourlyUsage kind="reference" />}
      <p className="leading-relaxed text-[var(--muted)]">
        {process.env.NODE_ENV === "development" ? "개발 테스트에서는 이미지가 클릭툰 서버를 거쳐 OpenAI API로 전송됩니다. 클릭툰은 원본 이미지를 저장하지 않으며 OpenAI의 처리·보관 정책이 적용됩니다. API 비용이 발생합니다. " : <>선택한 이미지는 이 기기의 브라우저에서 분석하며 클릭툰 서버로 업로드하거나 저장하지 않습니다.
        분석 모델은 Google에서, 실행 파일은 jsDelivr에서 다운로드합니다. 해당 서비스에 접속 정보가 전달되며,
        MediaPipe는 사용·성능 지표를 Google에 전송할 수 있습니다. </>}한 사람의 대략적인 포즈만 지원하며 가려진 부위는 부정확할 수 있습니다.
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
      {busy && <p role="status" className="text-[var(--muted)]">이미지에서 포즈를 분석하고 있어요. 첫 실행에는 모델 다운로드가 필요합니다.</p>}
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
