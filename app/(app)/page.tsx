"use client";
import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { nanoid } from "nanoid";
import { toast } from "sonner";
import { ChevronDown, CreditCard, Camera, Frame, Lightbulb, Palette, RefreshCw, Settings2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { GenerationAction } from "@/components/pose-editor/generation-action";
import { HourlyUsage } from "@/components/pose-editor/hourly-usage";
import { AccordionSection } from "@/components/pose-editor/accordion";
import { BonePanel } from "@/components/pose-editor/bone-panel";
import { UltimatePoseControls, UltimateRigControls } from "@/components/pose-editor/ultimate-rig-controls";
import { UltimateFigureControls } from "@/components/pose-editor/ultimate-figure-controls";
import { UltimateRigPresets } from "@/components/pose-editor/ultimate-rig-presets";
import { RigCanvasHelp } from "@/components/pose-editor/rig-canvas-help";
import { createUltimateRigPose, ULTIMATE_JOINTS, type UltimateJointId, type UltimateRigPose } from "@/lib/pose/ultimate-rig";
import type { ReferencePoseLandmarks } from "@/components/pose-editor/reference-pose-panel";
import type { ReferencePlacement } from "@/lib/pose/reference-placement";
import { referenceFigureHeight, referenceFigureSnapshot } from "@/lib/pose/reference-preview";
import { LightPad2D } from "@/components/pose-editor/light-pad";
import { CanvasSizeSelector } from "@/components/pose-editor/canvas-size";
import { SceneFigures } from "@/components/pose-editor/scene-figures";
import {
  FigureControls,
  type EditMode,
} from "@/components/pose-editor/figure-controls";
import { DistortionPanel } from "@/components/pose-editor/distortion-panel";
import { RenderModeSelector } from "@/components/pose-editor/render-mode";
import { PosePresets } from "@/components/pose-editor/pose-presets";
import { DuoPresetsPanel } from "@/components/pose-editor/duo-presets-panel";
import { UltimateDuoPresetsPanel } from "@/components/pose-editor/ultimate-duo-presets-panel";
import { ULTIMATE_DUO_PRESETS } from "@/components/pose-editor/ultimate-duo-presets";
import { PRESETS, applyPreset } from "@/components/pose-editor/presets";
import {
  DUO_PRESETS,
  placementToFigurePatch,
} from "@/components/pose-editor/duo-presets";
import { CONTROL_BONES } from "@/components/pose-editor/bones";
import { clampRotation } from "@/components/pose-editor/limits";
import type { CaptureResult } from "@/components/pose-editor/scene";
import { browserSupabase } from "@/lib/supabase/browser";
import {
  listLocalCharacters,
  type LocalCharacter,
} from "@/lib/local/characters";
import {
  remapFigureCharacters,
  takePendingGeneration,
} from "@/lib/local/pending";
import { syncLocalCharactersToServer } from "@/lib/local/sync";
import { isDemoUi } from "@/lib/demo-client";
import {
  CANVAS_SIZES,
  CanvasAspect,
  DEFAULT_POSE,
  Figure,
  FIGURE_SPACING,
  MAX_FIGURES,
  PoseState,
  Selection,
} from "@/types/pose";
import { CharacterWithUrls } from "@/types/character";
import { Provider } from "@/lib/providers/types";
import { applyDistortion } from "@/lib/distortion";
import { loadPose, savePose } from "@/lib/pose/storage";
import { track } from "@/lib/analytics/browser";

const PoseScene = dynamic(
  () => import("@/components/pose-editor/scene").then((m) => m.PoseScene),
  { ssr: false },
);

const EMPTY_CAPTURE: CaptureResult = { dataUrl: "", layout: [] };

const PoseDebugPanel = dynamic(() =>
  import("@/components/pose-editor/pose-debug-panel").then((m) => m.PoseDebugPanel),
);
const ReferencePosePanel = dynamic(() => import("@/components/pose-editor/reference-pose-panel").then((m) => m.ReferencePosePanel), { ssr: false });

// useSearchParams needs a Suspense boundary in Next 16.
export default function HomePage() {
  return (
    <Suspense fallback={null}>
      <PoseGenerator />
    </Suspense>
  );
}

// 로컬(IndexedDB) 캐릭터를 피커가 소비하는 shape로 어댑트.
function localToCharacter(c: LocalCharacter): CharacterWithUrls {
  const prim = c.images.front ?? c.images.side ?? c.images.back;
  const url = prim ? URL.createObjectURL(prim) : "";
  return {
    id: c.id,
    owner: null,
    name: c.name,
    ref_path: "",
    thumb_path: null,
    meta: c.meta,
    created_at: new Date(c.createdAt).toISOString(),
    updated_at: new Date(c.createdAt).toISOString(),
    ref_url: url,
    thumb_url: url,
  };
}

function PoseGenerator() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialCharId = searchParams.get("character");

  const [characters, setCharacters] = useState<CharacterWithUrls[] | null>(
    null,
  );
  const [pose, setPose] = useState<PoseState>(DEFAULT_POSE);
  const [referencePreview, setReferencePreview] = useState<{ figureId: string; base: string; pose: UltimateRigPose; height: number; rejected: number } | null>(null);
  const [cameraCommand, setCameraCommand] = useState<import("@/components/pose-editor/scene").CameraCommand | null>(null);
  const referenceRequest = useRef(0);
  const latestReferenceContext = useRef<{ pose: PoseState; figureId: string | null }>({ pose: DEFAULT_POSE, figureId: null });
  const [selection, setSelection] = useState<Selection | null>({ figureId: DEFAULT_POSE.figures[0].id, bone: null });
  const [editMode, setEditMode] = useState<EditMode>("bone");
  const [activeControl, setActiveControl] = useState<"figure" | "joint" | null>("figure");
  const [controlsOpen, setControlsOpen] = useState(true);
  const [showPoints, setShowPoints] = useState(false);
  const [ikDragging, setIkDragging] = useState(true);
  const [limitJoints, setLimitJoints] = useState(true);
  const [rigHint, setRigHint] = useState<string | null>(null);
  const [provider, setProvider] = useState<Provider>("google");
  const [extraPrompt, setExtraPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [genStatus, setGenStatus] = useState<"queued" | "processing" | null>(
    null,
  );
  const [resultUrl, setResultUrl] = useState<string | null>(null);
  const [resultGenerationId, setResultGenerationId] = useState<string | null>(null);
  const [retryRootId, setRetryRootId] = useState<string | null>(null);
  const [retryRemaining, setRetryRemaining] = useState<number | null>(null);
  const [genError, setGenError] = useState<string | null>(null);
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [quotaLeft, setQuotaLeft] = useState<number | null>(null);
  const [quotaUnlimited, setQuotaUnlimited] = useState(false);
  const [resumeArmed, setResumeArmed] = useState(false);
  const [demo, setDemo] = useState(false);
  const captureRef = useRef<() => CaptureResult>(() => EMPTY_CAPTURE);
  const retryRequestKeyRef = useRef<string | null>(null);
  const bootRef = useRef(false);
  const editTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const editCount = useRef(0);

  const notePoseEdit = useCallback(() => {
    editCount.current += 1;
    if (editTimer.current) clearTimeout(editTimer.current);
    editTimer.current = setTimeout(() => {
      track("pose_edited", { edit_count: editCount.current });
      editCount.current = 0;
    }, 1000);
  }, []);

  useEffect(() => () => {
    if (editTimer.current) clearTimeout(editTimer.current);
    if (editCount.current) track("pose_edited", { edit_count: editCount.current });
  }, []);

  // 시연 모드 배지 상태(쿠키) + 어드민 토글 리다이렉트(?demo=on/off) 피드백.
  useEffect(() => {
    setDemo(isDemoUi());
    const flag = searchParams.get("demo");
    if (flag === "on") toast.success("🎬 시연 모드 ON — 이 브라우저만 무제한·지정 이미지");
    else if (flag === "off") toast.info("시연 모드 OFF — 실제 파이프라인으로 복귀");
    if (flag) router.replace("/");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function refreshQuota() {
    try {
      const r = await fetch("/api/quota");
      if (!r.ok) return;
      const q = await r.json();
      setQuotaUnlimited(!!q.unlimited);
      setQuotaLeft(q.pose ? q.pose.left + (q.paidLeft ?? 0) : null);
    } catch {
      /* ignore */
    }
  }

  // 장면 복원 — 마운트 시 1회. 장면은 이제 특정 캐릭터에 종속되지 않으므로
  // 캐릭터를 바꿔도 다시 읽지 않는다. 레거시 모델 장면은 복원하지 않는다.
  useEffect(() => {
    const restored = loadPose();
    // ?character=<id> 딥링크(캐릭터 상세 → "이 캐릭터로 만들기")는 첫 피규어에 배정.
    const next: PoseState = initialCharId
      ? {
          ...restored,
          figures: restored.figures.map((f, i) =>
            i === 0 ? { ...f, characterId: initialCharId } : f,
          ),
        }
      : restored;
    setPose(next);
    setSelection({ figureId: next.figures[0].id, bone: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const t = setTimeout(() => savePose(pose), 300);
    return () => clearTimeout(t);
  }, [pose]);

  // 아직 아무 피규어에도 캐릭터가 없으면 첫 캐릭터로 채워 준다
  // (기존의 "첫 캐릭터 자동 선택"과 같은 편의).
  const seedFirstCharacter = useCallback((items: CharacterWithUrls[]) => {
    const first = items[0]?.id;
    if (!first) return;
    setPose((p) =>
      p.figures.some((f) => f.characterId)
        ? p
        : {
            ...p,
            figures: p.figures.map((f, i) =>
              i === 0 ? { ...f, characterId: first } : f,
            ),
          },
    );
  }, []);

  // 부트스트랩: 세션 확인 → (로그인) 로컬 캐릭터 동기화 + 서버 목록 + pending 재개,
  //             (미로그인) 로컬 캐릭터 목록. lazy-auth 흐름의 핵심.
  useEffect(() => {
    if (bootRef.current) return;
    bootRef.current = true;
    (async () => {
      const { data } = await browserSupabase().auth.getUser();
      const isAuthed = !!data.user;
      setAuthed(isAuthed);

      if (!isAuthed) {
        // 미로그인: 브라우저 로컬 캐릭터로 동작
        const locals = await listLocalCharacters().catch(() => []);
        const items = locals.map(localToCharacter);
        setCharacters(items);
        seedFirstCharacter(items);
        return;
      }

      // 로그인: 로컬 캐릭터가 있으면 서버로 이관
      const pending = takePendingGeneration();
      let mapping = new Map<string, string>();
      // 로컬 캐릭터는 조용히 계정으로 이관 (사용자에겐 구분 없는 경험)
      const locals = await listLocalCharacters().catch(() => []);
      if (locals.length) {
        mapping = await syncLocalCharactersToServer();
      }

      try {
        const r = await fetch("/api/characters");
        const json = await r.json();
        if (!r.ok) throw new Error(json.error ?? "load failed");
        const items: CharacterWithUrls[] = json.items;
        setCharacters(items);

        // pending 생성 재개: 가입 전 만든 장면/옵션 복원 → 자동 생성.
        // 이관으로 바뀐 id를 피규어 전원에 갈아 끼운다 — 하나라도 local:*로
        // 남으면 그 캐릭터를 못 찾아 생성이 404로 실패한다.
        const restored = pending
          ? remapFigureCharacters(pending.pose, mapping)
          : null;
        const known = new Set(items.map((c) => c.id));
        const resumable =
          !!restored &&
          restored.figures.every(
            (f) => f.characterId && known.has(f.characterId),
          );

        if (pending && restored && resumable) {
          setPose(restored);
          setSelection({ figureId: restored.figures[0].id, bone: null });
          setProvider(pending.provider);
          setExtraPrompt(pending.extraPrompt);
          toast.info("가입 완료! 요청했던 이미지를 이어서 생성할게요.");
          setResumeArmed(true);
        } else {
          seedFirstCharacter(items);
        }
      } catch (e) {
        toast.error(`캐릭터 불러오기 실패: ${(e as Error).message}`);
        setCharacters([]);
      }
      refreshQuota();
    })();

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 가입 후 자동 재개: 복원된 포즈가 3D 씬에 반영될 시간을 준 뒤 생성 실행.
  // 주의: 플래그는 타이머 발화 "후"에 내린다 — 먼저 내리면 cleanup이 타이머를 취소함.
  useEffect(() => {
    if (!resumeArmed || busy) return;
    const t = setTimeout(() => {
      setResumeArmed(false);
      generate();
    }, 1500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resumeArmed]);

  const selectedFigureId = selection?.figureId ?? null;
  const selectedBone = selection?.bone ?? null;

  const selectedFigure = useMemo(
    () => pose.figures.find((f) => f.id === selectedFigureId) ?? null,
    [pose.figures, selectedFigureId],
  );
  useEffect(() => { latestReferenceContext.current = { pose, figureId: selectedFigureId }; }, [pose, selectedFigureId]);

  const activeReferencePreview = referencePreview && selectedFigure?.id === referencePreview.figureId &&
    referenceFigureSnapshot(selectedFigure) === referencePreview.base ? referencePreview : null;
  const displayedPose = activeReferencePreview ? {
    ...pose,
    figures: pose.figures.map((figure) => figure.id === activeReferencePreview.figureId
      ? { ...figure, position: [figure.position[0], activeReferencePreview.height, figure.position[2]] as [number, number, number], ultimateRigPose: activeReferencePreview.pose } : figure),
  } : pose;

  async function previewReference(result: ReferencePoseLandmarks | { pose: UltimateRigPose; camera: import("@/lib/pose/reference-camera").ReferenceCamera; placement: ReferencePlacement }): Promise<boolean> {
    if (!selectedFigure?.ultimateRigPose) return false;
    const request = ++referenceRequest.current;
    const figureId = selectedFigure.id;
    const base = referenceFigureSnapshot(selectedFigure);
    if ("pose" in result) {
      const latest = latestReferenceContext.current;
      const figure = latest.pose.figures.find((item) => item.id === figureId);
      if (request !== referenceRequest.current || latest.figureId !== figureId || !figure || referenceFigureSnapshot(figure) !== base) return false;
      const height = referenceFigureHeight(figure, result.placement);
      const previewFigure: Figure = { ...figure, position: [figure.position[0], height, figure.position[2]] };
      setReferencePreview({ figureId, base, height, pose: { ...selectedFigure.ultimateRigPose, joints: { ...selectedFigure.ultimateRigPose.joints, ...result.pose.joints } }, rejected: 0 });
      setCameraCommand({ id: crypto.randomUUID(), action: "preview", camera: result.camera, figure: previewFigure });
      return true;
    }
    const [{ GLTFLoader }, { mediapipeToUltimatePose }] = await Promise.all([
      import("three/addons/loaders/GLTFLoader.js"),
      import("@/lib/pose/mediapipe-ultimate-pose"),
    ]);
    const model = await new GLTFLoader().loadAsync("/models/ultimate-bony.glb");
    const latest = latestReferenceContext.current;
    const figure = latest.pose.figures.find((item) => item.id === figureId);
    if (request !== referenceRequest.current || latest.figureId !== figureId || !figure || referenceFigureSnapshot(figure) !== base) return false;
    const converted = mediapipeToUltimatePose({
      scene: model.scene,
      pose: selectedFigure.ultimateRigPose,
      worldLandmarks: result.worldLandmarks.map((point, index) => ({ ...point, visibility: result.landmarks[index]?.visibility })),
      minimumVisibility: 0.5,
      maxDirectionErrorRadians: Math.PI / 9,
    });
    if (!converted.accepted.length) return false;
    setReferencePreview({ figureId, base, height: figure.position[1], pose: converted.pose, rejected: converted.rejected.length });
    return true;
  }

  function cancelReference() {
    referenceRequest.current += 1;
    setReferencePreview(null);
    setCameraCommand({ id: crypto.randomUUID(), action: "cancel" });
  }

  function applyReference(): boolean {
    if (!activeReferencePreview) return false;
    const { figureId, base, pose: next, height } = activeReferencePreview;
    setPose((current) => ({ ...current, figures: current.figures.map((figure) =>
      figure.id === figureId && referenceFigureSnapshot(figure) === base ? { ...figure, position: [figure.position[0], height, figure.position[2]], ultimateRigPose: next } : figure) }));
    notePoseEdit();
    referenceRequest.current += 1;
    setReferencePreview(null);
    setCameraCommand({ id: crypto.randomUUID(), action: "apply" });
    return true;
  }

  // 피규어 하나만 갈아 끼우는 공통 갱신자. 모든 포즈/배치 변경이 여기를 지난다.
  const updateFigure = useCallback(
    (figureId: string, fn: (f: Figure) => Figure) => {
      setPose((p) => ({
        ...p,
        figures: p.figures.map((f) => (f.id === figureId ? fn(f) : f)),
      }));
    },
    [],
  );

  // Slider path: apply per-axis human range-of-motion limits.
  const setRotation = useCallback(
    (name: string, rot: [number, number, number]) => {
      if (!selectedFigureId) return;
      const clamped = clampRotation(name, rot);
      notePoseEdit();
      updateFigure(selectedFigureId, (f) => ({
        ...f,
        bones: { ...f.bones, [name]: clamped },
      }));
    },
    [selectedFigureId, updateFigure, notePoseEdit],
  );

  // Gizmo path: store free 3D rotation as-is (clamping here causes the rotation
  // to snap onto the wrong axis at gimbal lock). 피규어 id는 씬이 알려 준다.
  const onRotateBone = useCallback(
    (figureId: string, bone: string, rot: [number, number, number]) => {
      notePoseEdit();
      updateFigure(figureId, (f) => f.ultimateRigPose ? ({
        ...f,
        ultimateRigPose: { ...f.ultimateRigPose, joints: { ...f.ultimateRigPose.joints, [bone]: rot } },
      }) : ({ ...f, bones: { ...f.bones, [bone]: rot } }));
    },
    [updateFigure, notePoseEdit],
  );

  const onTransformFigure = useCallback(
    (
      figureId: string,
      patch: { position?: [number, number, number]; rotationY?: number },
    ) => {
      notePoseEdit();
      updateFigure(figureId, (f) => ({ ...f, ...patch }));
    },
    [updateFigure, notePoseEdit],
  );

  const applyPresetById = useCallback(
    (presetId: string) => {
      const preset = PRESETS.find((p) => p.id === presetId);
      if (!preset || !selectedFigureId) return;
      track("pose_preset_applied", { preset_id: presetId, preset_type: "single" });
      updateFigure(selectedFigureId, (f) => ({
        ...f,
        bones: applyPreset(f.bones, preset),
        // 앉기·무릎 꿇기는 피규어를 내려 줘야 바닥에 앉은 것처럼 보인다.
        // 지정이 없는 자세는 지면(0)으로 되돌린다.
        position: [f.position[0], preset.groundY ?? 0, f.position[2]],
      }));
    },
    [selectedFigureId, updateFigure],
  );

  // Apply a saved pose's bones (clamped) as a complete replacement.
  const applyBones = useCallback(
    (bones: Record<string, [number, number, number]>) => {
      if (!selectedFigureId) return;
      const next: Record<string, [number, number, number]> = {};
      for (const [name, rot] of Object.entries(bones)) {
        next[name] = clampRotation(name, rot);
      }
      updateFigure(selectedFigureId, (f) => ({ ...f, bones: next }));
    },
    [selectedFigureId, updateFigure],
  );

  const resetBone = useCallback(
    (name: string) => {
      if (!selectedFigureId) return;
      updateFigure(selectedFigureId, (f) => {
        const bones = { ...f.bones };
        delete bones[name];
        return { ...f, bones };
      });
    },
    [selectedFigureId, updateFigure],
  );

  // 선택한 피규어의 포즈만 초기화. 장면 구성·배치·카메라·출력 설정은 유지.
  const resetFigurePose = useCallback(() => {
    if (!selectedFigureId) return;
    updateFigure(selectedFigureId, (f) => ({ ...f, bones: {} }));
  }, [selectedFigureId, updateFigure]);

  const resetPlacement = useCallback(() => {
    if (!selectedFigureId) return;
    updateFigure(selectedFigureId, (f) => ({
      ...f,
      position: [0, 0, 0],
      rotationY: 0,
      scale: 1,
    }));
  }, [selectedFigureId, updateFigure]);

  const setFigureScale = useCallback(
    (scale: number) => {
      if (!selectedFigureId) return;
      updateFigure(selectedFigureId, (f) => ({ ...f, scale }));
    },
    [selectedFigureId, updateFigure],
  );

  // 접지 높이. 프리셋이 넣어 준 값을 관절을 직접 고친 뒤 다시 맞출 때 쓴다
  // (이동 기즈모는 바닥면 전용이라 높이를 못 건드린다).
  const setFigureHeight = useCallback(
    (y: number) => {
      if (!selectedFigureId) return;
      updateFigure(selectedFigureId, (f) => ({
        ...f,
        position: [f.position[0], y, f.position[2]],
      }));
    },
    [selectedFigureId, updateFigure],
  );

  const addFigure = useCallback(() => {
    if (pose.figures.length >= MAX_FIGURES) return;
    track("figure_added", { figure_count: pose.figures.length + 1, via: "manual" });
    const id = nanoid(8);
    setPose((p) => {
      if (p.figures.length >= MAX_FIGURES) return p;
      // 기존 피규어와 겹치지 않게 오른쪽으로 벌려 세운다.
      const rightmost = p.figures.reduce(
        (m, f) => Math.max(m, f.position[0]),
        0,
      );
      const next: Figure = {
        id,
        characterId: null,
        bones: {},
        ultimateRigPose: createUltimateRigPose(),
        position: [rightmost + FIGURE_SPACING, 0, 0],
        rotationY: 0,
        scale: 1,
      };
      return { ...p, figures: [...p.figures, next] };
    });
    setSelection({ figureId: id, bone: null });
  }, [pose.figures.length]);

  // 2인 구도 프리셋 — 앞의 두 피규어에 뼈·배치·방향을 한 번에 적용한다.
  const applyDuoPreset = useCallback(
    (id: string) => {
      const preset = DUO_PRESETS.find((p) => p.id === id);
      if (!preset) return;
      const needsPartner = pose.figures.length < 2;
      track("pose_preset_applied", { preset_id: id, preset_type: "duo" });
      if (needsPartner) track("figure_added", { figure_count: 2, via: "duo_preset" });
      // id는 updater 밖에서 만든다 — StrictMode의 이중 호출로 서로 다른 id가
      // 생기면 방금 추가한 피규어를 두 번 만들게 된다.
      const partnerId = nanoid(8);
      setPose((p) => {
        const figures =
          p.figures.length >= 2
            ? p.figures
            : [
                ...p.figures,
                {
                  id: partnerId,
                  characterId: null,
                  bones: {},
                  position: [FIGURE_SPACING, 0, 0] as [number, number, number],
                  rotationY: 0,
                  scale: 1,
                },
              ];
        const [a, b, ...rest] = figures;
        return {
          ...p,
          figures: [
            { ...a, ...placementToFigurePatch(preset.left) },
            { ...b, ...placementToFigurePatch(preset.right) },
            ...rest,
          ],
        };
      });
      if (needsPartner)
        toast.info("상대역 피규어를 추가했어요", {
          description: "장면 구성에서 캐릭터를 배정해주세요.",
        });
    },
    [pose.figures.length],
  );

  const applyUltimateDuoPreset = useCallback((id: string) => {
    const preset = ULTIMATE_DUO_PRESETS.find((item) => item.id === id);
    if (!preset || pose.figures.slice(0, 2).some((figure) => !figure.ultimateRigPose)) return;
    const needsPartner = pose.figures.length < 2;
    const partnerId = nanoid(8);
    track("pose_preset_applied", { preset_id: id, preset_type: "duo" });
    if (needsPartner) track("figure_added", { figure_count: 2, via: "duo_preset" });
    notePoseEdit();
    setPose((current) => {
      if (current.figures.slice(0, 2).some((figure) => !figure.ultimateRigPose)) return current;
      const figures = current.figures.length >= 2 ? current.figures : [...current.figures, {
        id: partnerId, characterId: null, bones: {}, ultimateRigPose: createUltimateRigPose(),
        position: [FIGURE_SPACING, 0, 0] as [number, number, number], rotationY: 0, scale: 1,
      }];
      const [first, second, ...rest] = figures;
      const apply = (figure: Figure, placement: typeof preset.left): Figure => ({
        ...figure, position: [...placement.position], rotationY: placement.rotationY,
        ultimateRigPose: structuredClone(placement.pose),
      });
      return { ...current, figures: [apply(first, preset.left), apply(second, preset.right), ...rest] };
    });
    if (needsPartner) toast.info("상대역 피규어를 추가했어요", { description: "장면 구성에서 캐릭터를 배정해주세요." });
  }, [pose.figures, notePoseEdit]);

  const removeFigure = useCallback((figureId: string) => {
    if (pose.figures.length <= 1 || !pose.figures.some((figure) => figure.id === figureId)) return;
    track("figure_removed", { figure_count: pose.figures.length - 1 });
    setPose((p) =>
      p.figures.length <= 1
        ? p // 장면에는 최소 한 명이 있어야 한다
        : { ...p, figures: p.figures.filter((f) => f.id !== figureId) },
    );
    const nextFigure = pose.figures.find((figure) => figure.id !== figureId);
    setSelection((s) => s?.figureId === figureId && nextFigure ? { figureId: nextFigure.id, bone: null } : s);
  }, [pose.figures]);

  const assignCharacter = useCallback(
    (figureId: string, characterId: string) => {
      track("character_selected", {});
      updateFigure(figureId, (f) => ({ ...f, characterId }));
      setSelection((s) => s ?? { figureId, bone: null });
    },
    [updateFigure],
  );

  const selectFigure = useCallback((figureId: string) => {
    setSelection({ figureId, bone: null });
  }, []);

  // 관절 모드를 벗어나면 관절 선택을 풀어 피규어 기즈모로 전환한다.
  const changeEditMode = useCallback((next: EditMode) => {
    setEditMode(next);
    if (next !== "bone") setSelection((s) => (s ? { ...s, bone: null } : s));
  }, []);

  const selectBoneFromPanel = useCallback(
    (name: string | null) => {
      if (!selectedFigureId) return;
      setEditMode("bone");
      setSelection({ figureId: selectedFigureId, bone: name });
    },
    [selectedFigureId],
  );

  const registerCapture = useCallback((fn: () => CaptureResult) => {
    captureRef.current = fn;
  }, []);

  const rawCapture = useCallback(
    () => captureRef.current?.().dataUrl ?? "",
    [],
  );

  const characterById = useMemo(
    () => new Map((characters ?? []).map((c) => [c.id, c])),
    [characters],
  );

  // 결과 화면의 "갤러리에서 보기" 링크가 향할 대표 캐릭터.
  const primaryCharacter = useMemo(() => {
    const id = pose.figures.find((f) => f.characterId)?.characterId;
    return id ? (characterById.get(id) ?? null) : null;
  }, [pose.figures, characterById]);

  const sceneLabel = useMemo(
    () =>
      pose.figures
        .map((f) =>
          f.characterId
            ? (characterById.get(f.characterId)?.name ?? "삭제됨")
            : "미배정",
        )
        .join(" · "),
    [pose.figures, characterById],
  );

  // Human-readable name of the currently selected joint, for the 세부 조정 badge.
  const selectedBoneLabel = useMemo(() => {
    if (!selectedBone) return null;
    if (selectedFigure?.ultimateRigPose && selectedBone in ULTIMATE_JOINTS) return ULTIMATE_JOINTS[selectedBone as UltimateJointId].label;
    const b = CONTROL_BONES.find((x) => x.name === selectedBone);
    return b ? `${b.group} ${b.label}` : selectedBone;
  }, [selectedBone, selectedFigure]);

  const aspect = pose.aspect;
  const dims = CANVAS_SIZES[aspect];
  const arNum = dims.w / dims.h;

  // Capture raw canvas → apply lens distortion → final dataURL + 화면 배치.
  async function captureFinal(): Promise<CaptureResult> {
    const raw = captureRef.current?.();
    if (!raw?.dataUrl) throw new Error("캔버스 캡처 실패");
    return {
      dataUrl: await applyDistortion(
        raw.dataUrl,
        pose.distortion.type,
        pose.distortion.strength,
      ),
      layout: raw.layout,
    };
  }

  // 생성은 비동기 — enqueue 후 row 상태를 폴링한다(done/failed까지). (SDD §4-D3)
  async function pollGeneration(generationId: string): Promise<void> {
    const maxAttempts = 150; // ~5분 (2s 간격)
    for (let i = 0; i < maxAttempts; i++) {
      await new Promise((res) => setTimeout(res, 2000));
      const r = await fetch(`/api/generations/${generationId}`);
      const json = await r.json();
      if (!r.ok) throw new Error(json.error ?? "상태 조회 실패");
      const status = json.generation?.status;
      if (status === "processing") setGenStatus("processing");
      if (status === "done") {
        setResultUrl(json.result_url);
        setResultGenerationId(generationId);
        setRetryRootId(typeof json.retryRootId === "string" ? json.retryRootId : null);
        setRetryRemaining(typeof json.retryRemaining === "number" ? json.retryRemaining : null);
        toast.success("생성 완료");
        return;
      }
      if (status === "failed") {
        throw new Error(json.generation?.error_message ?? "생성에 실패했습니다");
      }
    }
    throw new Error("시간 초과 — 잠시 후 갤러리에서 확인해주세요");
  }

  async function generate() {
    if (busy) return;
    if (activeReferencePreview) {
      toast.info("이미지 포즈를 적용하거나 취소한 뒤 생성해 주세요.");
      return;
    }
    if (authed === null) {
      toast.info("로그인 상태를 확인하고 있어요. 잠시 후 다시 시도해 주세요.");
      return;
    }
    if (!authed) {
      // 로그인 이동 전 편집 중인 장면을 동기적으로 저장한다.
      savePose(pose);
      toast.info("AI 생성은 로그인 후 이용할 수 있어요", {
        description: "로그인 후 이 브라우저에서 작업을 이어서 진행할 수 있어요.",
      });
      router.push("/login");
      return;
    }
    // 장면의 모든 피규어에 캐릭터가 배정돼 있어야 한다 — 서버도 같은 규칙으로
    // 400을 돌려주지만, 여기서 먼저 걸러 캡처/업로드를 낭비하지 않는다.
    if (pose.figures.some((f) => !f.characterId)) {
      toast.error("모든 피규어에 캐릭터를 배정하세요");
      return;
    }
    setBusy(true);
    track("generation_requested", { kind: "pose", provider, figure_count: pose.figures.length, aspect: pose.aspect, render_mode: pose.renderMode });
    setResultUrl(null);
    setResultGenerationId(null);
    setRetryRootId(null);
    setRetryRemaining(null);
    retryRequestKeyRef.current = null;
    setGenError(null);
    setGenStatus("queued");
    let queued = false;
    try {
      const { dataUrl, layout } = await captureFinal();
      if (layout.some(({ x, y }) => x < 0 || x > 1 || y < 0 || y > 1) &&
          !window.confirm("인물의 중심이 출력 프레임 밖에 있습니다. 해당 인물이 이미지에 나오지 않거나 일부만 나올 수 있습니다. 계속 생성할까요?")) {
        return;
      }
      const r = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider,
          poseRenderDataUrl: dataUrl,
          pose,
          // 마네킹↔캐릭터를 잇는 근거. 서버가 이걸로 프롬프트의 위치 서술을 만든다.
          layout,
          extraPrompt,
        }),
      });
      const json = await r.json();
      window.dispatchEvent(new Event("clicktoon:hourly-usage"));
      if (!r.ok) {
        track("generation_request_failed", { kind: "pose", stage: "http", status: r.status });
        if (json.code === "QUOTA_EXCEEDED") {
          toast.error("사용 가능한 AI 생성 횟수가 없습니다", {
            description: "크레딧을 충전하면 계속 생성할 수 있어요.",
            duration: 10000,
            action: {
              label: "충전하기",
              onClick: () => router.push("/charge"),
            },
          });
        } else {
          toast.error(json.error ?? "생성 요청 실패", { duration: 8000 });
        }
        return;
      }
      queued = true;
      await pollGeneration(json.generationId);
      refreshQuota();
    } catch (e) {
      if (!queued) track("generation_request_failed", { kind: "pose", stage: "capture_or_network" });
      const msg = (e as Error).message;
      setGenError(msg);
      toast.error(`생성 실패: ${msg}`, { duration: 8000 });
    } finally {
      setBusy(false);
      setGenStatus(null);
    }
  }

  // Reuse the server-side snapshot, never the current editable scene.
  async function retryQuality() {
    if (busy || !resultGenerationId || !retryRootId || (!retryRemaining && !retryRequestKeyRef.current)) return;
    setBusy(true);
    setGenStatus("queued");
    try {
      const idempotencyKey = retryRequestKeyRef.current ?? crypto.randomUUID();
      retryRequestKeyRef.current = idempotencyKey;
      const r = await fetch(`/api/generations/${resultGenerationId}/retry`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idempotencyKey }),
      });
      const json = await r.json();
      if (!r.ok) {
        // Only a definite client rejection establishes that no job was queued.
        if (r.status >= 400 && r.status < 500) retryRequestKeyRef.current = null;
        throw new Error(json.error ?? "재시도 요청에 실패했습니다.");
      }
      retryRequestKeyRef.current = null;
      await pollGeneration(json.generationId);
    } catch (e) {
      toast.error(`재시도 실패: ${(e as Error).message}`, { duration: 8000 });
      // A queued attempt can fail or time out after consuming an attempt.
      try {
        const r = await fetch(`/api/generations/${retryRootId}`);
        const json = await r.json();
        setRetryRemaining(r.ok && typeof json.retryRemaining === "number" ? json.retryRemaining : null);
      } catch {
        setRetryRemaining(null);
      }
    } finally {
      setBusy(false);
      setGenStatus(null);
    }
  }

  async function downloadCapture() {
    if (activeReferencePreview) {
      toast.info("이미지 포즈를 적용하거나 취소한 뒤 저장해 주세요.");
      return;
    }
    try {
      const { dataUrl } = await captureFinal();
      const a = document.createElement("a");
      a.href = dataUrl;
      a.download = "pose-preview.png";
      a.click();
      track("pose_capture_downloaded", { figure_count: pose.figures.length });
    } catch (e) {
      toast.error(`캡처 실패: ${(e as Error).message}`);
    }
  }

  return (
    <main
      className="grid grid-cols-1 gap-4 p-4 lg:h-[calc(100dvh-4rem)] lg:grid-cols-[minmax(0,1fr)_320px] lg:grid-rows-[minmax(0,1fr)] xl:grid-cols-[minmax(0,1fr)_360px]"
    >
      {/* Center — 포즈 에디터 + (결과 시) 생성 이미지가 메인 */}
      <div className="flex min-h-[55vh] flex-col overflow-hidden rounded-2xl bg-[var(--canvas-surround)] lg:flex-row">
        {/* 3D 포즈: 결과가 있으면 좁은 왼쪽 사이드(모바일은 상단), 없으면 중앙 전체 */}
        <div
          className={[
            "relative flex items-center justify-center overflow-hidden p-4",
            resultUrl
              ? "flex-1 border-b border-[var(--border)] lg:w-64 lg:flex-none lg:shrink-0 lg:border-b-0 lg:border-r"
              : "flex-1",
          ].join(" ")}
          style={{ containerType: "size" }}
        >
          <div
            className={[
              "relative h-full w-full overflow-hidden rounded-2xl border border-[var(--border)] bg-black",
              // 결과 뷰: 캔버스 고정 — 포즈/카메라 조작 불가(정적 스냅샷)
              resultUrl ? "pointer-events-none" : "",
            ].join(" ")}
          >
            <PoseScene
              pose={displayedPose}
              selection={selection}
              figureMode={editMode === "rotate" ? "rotate" : "translate"}
              boneEditing={!!selectedFigure?.ultimateRigPose || editMode === "bone"}
              onSelect={setSelection}
              onRotateBone={onRotateBone}
              onTransformFigure={onTransformFigure}
              registerCapture={registerCapture}
              showPoints={showPoints}
              ikDragging={ikDragging}
              limitJoints={limitJoints}
              onHint={setRigHint}
              cameraCommand={cameraCommand}
            />
            {!resultUrl && <div
              aria-label={`출력 프레임 ${aspect}`}
              className="pointer-events-none absolute left-1/2 top-1/2 z-[1] -translate-x-1/2 -translate-y-1/2 border border-white/80 shadow-[0_0_0_9999px_rgba(30,24,36,0.16)]"
              style={{ width: `min(100cqw, calc(100cqh * ${arNum}))`, height: `min(100cqh, calc(100cqw / ${arNum}))` }}
            />}
            <RigCanvasHelp controlsVisible={!resultUrl && pose.figures.some((figure) => !!figure.ultimateRigPose)} showPoints={showPoints} ikDragging={ikDragging} limitJoints={limitJoints} onShowPointsChange={setShowPoints} onIkDraggingChange={setIkDragging} onLimitJointsChange={setLimitJoints} />
            {rigHint && !resultUrl && <div className="pointer-events-none absolute bottom-4 left-1/2 z-10 -translate-x-1/2 rounded-full bg-[#403748]/90 px-3 py-2 text-xs text-white" role="status">{rigHint}</div>}
            <div className="pointer-events-none absolute right-2 top-2 rounded-md bg-[var(--surface)]/80 px-2 py-0.5 text-[10px] backdrop-blur">
              {resultUrl
                ? "포즈"
                : `${sceneLabel} · ${aspect} · ${pose.renderMode === "sketch" ? "스케치" : "채색"}${pose.distortion.type !== "none" ? " · 왜곡" : ""}`}
            </div>
          </div>
        </div>

        {/* 생성 이미지 — 중앙 메인 */}
        {resultUrl && (
          <div className="relative flex flex-1 items-center justify-center overflow-hidden p-4">
            <button
              type="button"
              onClick={() => setResultUrl(null)}
              disabled={busy}
              title="편집으로 돌아가기"
              className="absolute right-3 top-3 z-10 rounded-md bg-[var(--surface)]/90 p-1.5 text-[var(--muted)] backdrop-blur transition hover:text-[var(--foreground)]"
            >
              <X size={16} />
            </button>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={resultUrl}
              alt="생성 결과"
              className="max-h-full max-w-full rounded-lg border border-[var(--border)] object-contain shadow-lg"
            />
            <div className="absolute bottom-3 flex flex-col items-center gap-2">
              <Button type="button" variant="outline" disabled={busy || !retryRootId || (!retryRequestKeyRef.current && (retryRemaining === null || retryRemaining <= 0))} onClick={() => void retryQuality()}>
                <RefreshCw className={busy ? "animate-spin" : ""} />
                {busy ? "같은 조건으로 생성 중…" : retryRequestKeyRef.current ? "재시도 요청 상태 다시 확인" : retryRemaining === null ? "재시도 정보 확인 불가" : `같은 조건으로 재시도 (남은 ${retryRemaining}회)`}
              </Button>
              <p className="rounded-md bg-[var(--surface)]/90 px-2 py-1 text-[10px] text-[var(--muted)]">작업당 최대 2회 · AI 생성 크레딧과 별개</p>
            <Link
              href={
                primaryCharacter
                  ? `/characters/${primaryCharacter.id}`
                  : "/gallery"
              }
              className="rounded-md bg-[var(--surface)]/90 px-3 py-1.5 text-xs text-[var(--muted)] backdrop-blur transition hover:text-[var(--foreground)]"
            >
              갤러리에서 보기 →
            </Link>
            </div>
          </div>
        )}
      </div>

      {/* Sidebar */}
      <aside className="flex h-full min-h-0 flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--background)] [&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-offset-2 [&_button:focus-visible]:outline-[var(--accent)] [&_select:focus-visible]:outline-2 [&_select:focus-visible]:outline-offset-2 [&_select:focus-visible]:outline-[var(--accent)]">
        {/* Accordion sections (independent open/close) */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          <div className="px-1 pb-2 pt-2">
            <p className="text-xs font-medium text-[var(--accent)]">나만의 장면 만들기</p>
            <h1 className="mt-1 text-xl font-semibold tracking-tight">포즈 작업실</h1>
            <p className="mt-1 text-xs leading-relaxed text-[var(--muted)]">관절을 직접 움직여 원하는 포즈를 만들어 보세요.</p>
          </div>
          <section aria-label="장면 구성" className="space-y-3 px-1 py-2">
            <SceneFigures
              figures={pose.figures}
              characters={characters ?? []}
              selectedFigureId={selectedFigureId}
              loading={characters === null}
              onSelectFigure={selectFigure}
              onAddFigure={addFigure}
              onRemoveFigure={removeFigure}
              onAssignCharacter={assignCharacter}
            />
          </section>
          {process.env.NODE_ENV === "development" && <AccordionSection icon={<span aria-hidden="true">✦</span>} title="이미지로 포즈 가져오기 (실험 중)">
            {selectedFigure?.ultimateRigPose ? <ReferencePosePanel key={selectedFigure.id} authenticated={authed === true} basePose={selectedFigure.ultimateRigPose} onPreview={previewReference} onApply={applyReference} onCancel={cancelReference} /> : <p className="text-xs text-[var(--muted)]">새 모델 인물을 선택해 주세요.</p>}
            {activeReferencePreview && <p className="text-xs text-[var(--muted)]">미리보기 중입니다.{activeReferencePreview.rejected > 0 ? ` 확인하기 어려운 ${activeReferencePreview.rejected}개 부위는 기존 포즈를 유지합니다.` : ""}</p>}
          </AccordionSection>}
          {process.env.NODE_ENV === "development" && searchParams.get("poseDebug") === "1" && (
            <PoseDebugPanel
              pose={pose}
              disabled={busy}
              onApply={(figures) => {
                setPose((current) => ({ ...current, figures }));
                setSelection({ figureId: figures[0].id, bone: null });
              }}
            />
          )}
          <AccordionSection icon={<span aria-hidden="true">✦</span>} title="포즈 및 구도 프리셋">
            {selectedFigure ? <AccordionSection icon={<span aria-hidden="true">✦</span>} title="1인 자세 프리셋">
              {selectedFigure.ultimateRigPose ? <UltimateRigPresets onApply={(next, id) => { track("pose_preset_applied", { preset_id: id, preset_type: "single" }); notePoseEdit(); updateFigure(selectedFigure.id, (figure) => ({ ...figure, ultimateRigPose: next })); }} /> : <PosePresets currentBones={selectedFigure.bones} onApplyPreset={applyPresetById} onApplyBones={applyBones} />}
            </AccordionSection> : <p className="text-xs text-[var(--muted)]">프리셋을 적용할 인물을 선택해 주세요.</p>}
            {pose.figures.length >= 2 && !pose.figures.some((figure) => figure.ultimateRigPose) && <AccordionSection icon={<span aria-hidden="true">✦</span>} title="2인 구도 프리셋"><DuoPresetsPanel figureCount={pose.figures.length} onApply={applyDuoPreset} /></AccordionSection>}
            {pose.figures.length >= 2 && selectedFigure?.ultimateRigPose && pose.figures.slice(0, 2).every((figure) => !!figure.ultimateRigPose) && <AccordionSection icon={<span aria-hidden="true">✦</span>} title="2인 구도 프리셋"><UltimateDuoPresetsPanel figureCount={pose.figures.length} onApply={applyUltimateDuoPreset} /></AccordionSection>}
          </AccordionSection>
          <section aria-label="인물 및 관절 조작" className="rounded-xl bg-[var(--surface)]">
          <div className="lg:sticky lg:top-0 z-10 rounded-xl bg-[var(--surface)]/95 p-3 backdrop-blur-sm" aria-label="주요 조작 카테고리">
            <button type="button" aria-expanded={controlsOpen} aria-controls="pose-controls-content" onClick={() => setControlsOpen((open) => !open)} className="flex w-full items-center justify-between gap-2 rounded-lg px-1 py-1.5 text-left text-sm font-semibold text-[var(--foreground)]">
              인물 및 관절 조작 <ChevronDown size={16} className={`text-[var(--muted)] transition-transform ${controlsOpen ? "rotate-180" : ""}`} />
            </button>
            {controlsOpen && (
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-[var(--surface-2)] p-1">
              {([{ id: "figure", label: "인물 조작" }, { id: "joint", label: "관절 세부 조정" }] as const).map(({ id, label }) => (
                <button key={id} type="button" aria-expanded={activeControl === id} aria-controls={`pose-control-${id}`} onClick={() => setActiveControl((current) => current === id ? null : id)} className={`rounded-lg px-2 py-2.5 text-xs font-semibold transition ${activeControl === id ? "bg-[var(--surface)] text-[var(--accent)] shadow-sm" : "text-[var(--muted)] hover:text-[var(--foreground)]"}`}>
                  {label}
                </button>
              ))}
            </div>
            )}
          </div>
          <div id="pose-controls-content" hidden={!controlsOpen} className="px-3 pb-3">
          <section id="pose-control-figure" aria-label="인물 조작" hidden={activeControl !== "figure"} className="space-y-3 px-1 py-2">
            {selectedFigure?.ultimateRigPose ? <UltimateFigureControls
              figure={selectedFigure}
              onTransform={(patch) => onTransformFigure(selectedFigure.id, patch)}
              onScaleChange={setFigureScale}
              onReset={resetPlacement}
            /> : <FigureControls
              figure={selectedFigure}
              mode={editMode}
              onModeChange={changeEditMode}
              onScaleChange={setFigureScale}
              onHeightChange={setFigureHeight}
              onResetPlacement={resetPlacement}
            />}
            {selectedFigure && !selectedFigure.ultimateRigPose && <button type="button" className="rounded-lg bg-[var(--surface-2)] px-3 py-2 text-xs hover:bg-[var(--accent)]/15" onClick={() => { updateFigure(selectedFigure.id, (figure) => ({ ...figure, ultimateRigPose: createUltimateRigPose() })); setSelection({ figureId: selectedFigure.id, bone: null }); toast.info("새 모델로 전환했습니다. 기존 모델의 포즈 데이터는 보존됩니다."); }}>선택 인물을 새 모델로 전환</button>}
            {selectedFigure?.ultimateRigPose && Object.keys(selectedFigure.bones).length > 0 && <p className="text-xs leading-relaxed text-[var(--muted)]">이전 모델의 관절 데이터도 보존되어 있습니다. 현재 새 모델의 포즈와는 별개입니다.</p>}
            {selectedFigure?.ultimateRigPose && <AccordionSection icon={<span aria-hidden="true">✦</span>} title="전체 포즈 조정"><UltimatePoseControls pose={selectedFigure.ultimateRigPose} onChange={(next) => { notePoseEdit(); updateFigure(selectedFigure.id, (figure) => ({ ...figure, ultimateRigPose: next })); }} /></AccordionSection>}
          </section>
          <section id="pose-control-joint" aria-label="관절 세부 조정" hidden={activeControl !== "joint"} className="space-y-3 px-1 py-2">
            <h2 className="text-sm font-semibold">관절 세부 조정{selectedBoneLabel ? ` · ${selectedBoneLabel}` : ""}</h2>
            {!selectedFigure ? <p className="text-xs text-[var(--muted)]">장면 구성이나 캔버스에서 인물을 선택해 주세요.</p> : selectedFigure.ultimateRigPose ? <UltimateRigControls pose={selectedFigure.ultimateRigPose} selected={selectedBone} limitJoints={limitJoints} onSelect={selectBoneFromPanel} onChange={(next) => { notePoseEdit(); updateFigure(selectedFigure.id, (figure) => ({ ...figure, ultimateRigPose: next })); }} /> : <BonePanel
              selected={selectedBone}
              rotations={selectedFigure?.bones ?? {}}
              onSelect={selectBoneFromPanel}
              onRotate={setRotation}
              onResetBone={resetBone}
              onResetAll={resetFigurePose}
            />}
          </section>
          </div>
          </section>

          <AccordionSection icon={<Settings2 size={16} />} title="장면 및 출력 설정">
          <AccordionSection icon={<Frame size={16} />} title="캔버스">
            <CanvasSizeSelector
              value={aspect}
              onChange={(a: CanvasAspect) => setPose((p) => ({ ...p, aspect: a }))}
            />
          </AccordionSection>

          <AccordionSection icon={<Camera size={16} />} title="카메라">
            <DistortionPanel
              value={pose.distortion}
              onChange={(d) => setPose((p) => ({ ...p, distortion: d }))}
              capture={rawCapture}
            />
          </AccordionSection>

          <AccordionSection icon={<Lightbulb size={16} />} title="조명">
            <LightPad2D
              light={pose.light2d}
              onChange={(l) => setPose((p) => ({ ...p, light2d: l }))}
              disabled={pose.renderMode === "sketch"}
              disabledNote="스케치 모드에서는 광원이 결과물에 적용되지 않습니다. (출력 스타일에서 채색 모드로 전환)"
            />
          </AccordionSection>

          <AccordionSection
            icon={<Palette size={16} />}
            title="출력 스타일"
          >
            <RenderModeSelector
              value={pose.renderMode}
              onChange={(m) => setPose((p) => ({ ...p, renderMode: m }))}
            />
          </AccordionSection>
          </AccordionSection>
        </div>

        {/* Persistent action footer */}
        <div className="shrink-0 space-y-2 bg-[var(--surface)] p-4">
          {authed && !demo && <HourlyUsage kind="generation" />}
          <p className="text-center text-[10px] text-[var(--muted)]">
            {demo
              ? "🎬 시연 모드 — 무제한 생성 (지정 이미지)"
              : quotaUnlimited
                ? "베타 생성 크레딧 무제한"
                : authed === false
              ? "가입하면 베타 기간 무제한 생성"
              : quotaLeft !== null
                ? `남은 포즈 생성 ${quotaLeft}회`
                : " "}
          </p>
          {authed && !demo && !quotaUnlimited && quotaLeft === 0 && (
            <Link href="/charge" className="block">
              <Button variant="secondary" className="w-full">
                <CreditCard /> 크레딧 충전하기
              </Button>
            </Link>
          )}
          <GenerationAction provider={provider} onProviderChange={setProvider} extraPrompt={extraPrompt} onExtraPromptChange={setExtraPrompt} busy={busy} genStatus={genStatus} genError={genError} onGenerate={() => void generate()} onRetry={() => { track("generation_retry_requested", { kind: "pose" }); void generate(); }} />
          <Button
            variant="secondary"
            type="button"
            onClick={downloadCapture}
            className="w-full"
          >
            <Camera /> 캔버스 캡처
          </Button>
        </div>
      </aside>
    </main>
  );
}
