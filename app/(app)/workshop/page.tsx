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
import { CreditCard, Camera, Frame, ImagePlus, Lightbulb, Palette, Redo2, RefreshCw, Save, Undo2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { GenerationAction } from "@/components/pose-editor/generation-action";
import { BusyOverlay } from "@/components/pose-editor/busy-overlay";
import { ToolbarButton } from "@/components/pose-editor/toolbar-button";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useGeneration, type GenerationResult } from "@/components/generation-provider";
import { charactersQuery, galleryQuery, invalidateCharacters, quotaQuery } from "@/lib/data/queries";
import { generationsLeft } from "@/lib/quota";
import { useHydrated } from "@/lib/ui/use-hydrated";
import { HourlyUsage } from "@/components/pose-editor/hourly-usage";
import { UltimateFigureControls } from "@/components/pose-editor/ultimate-figure-controls";
import { RigCanvasHelp } from "@/components/pose-editor/rig-canvas-help";
import { createUltimateRigPose } from "@/lib/pose/ultimate-rig";
import { imageFileFrom, type PhotoPoseApply, type PhotoPoseRequest } from "@/components/pose-editor/photo-pose-flow";
import { useUndoHistory } from "@/lib/ui/use-undo-history";
import { buildPhotoFigures } from "@/lib/pose/photo-scene";
import { sceneWithComposition } from "@/lib/pose/home-compositions";
import { createFromExample, type ExampleCharacter } from "@/lib/characters/examples";
import { LightPad2D } from "@/components/pose-editor/light-pad";
import { CanvasSizeSelector } from "@/components/pose-editor/canvas-size";
import { CharacterTab } from "@/components/pose-editor/workshop/character-tab";
import { PoseTab } from "@/components/pose-editor/workshop/pose-tab";
import { LightPresets } from "@/components/pose-editor/workshop/light-presets";
import { StylePicker } from "@/components/pose-editor/workshop/style-picker";
import { SaveSceneDialog, type SaveSceneRequest } from "@/components/pose-editor/workshop/save-scene-dialog";
import type { SavedScene, SavedSceneInput } from "@/lib/pose/saved-scenes";
import { thumbnailFromCapture, useSavedPoses } from "@/lib/pose/use-saved-poses";
import { PAINT_STYLES, renderModeForStyle, type PaintStyle } from "@/lib/pose/paint-styles";
import type { UltimateRigPose } from "@/lib/pose/ultimate-rig";
import {
  FigureControls,
  type EditMode,
} from "@/components/pose-editor/figure-controls";
import { DistortionPanel } from "@/components/pose-editor/distortion-panel";
import { PosePresets } from "@/components/pose-editor/pose-presets";
import { DuoPresetsPanel } from "@/components/pose-editor/duo-presets-panel";
import { ULTIMATE_DUO_PRESETS } from "@/components/pose-editor/ultimate-duo-presets";
import { PRESETS, applyPreset } from "@/components/pose-editor/presets";
import {
  DUO_PRESETS,
  placementToFigurePatch,
} from "@/components/pose-editor/duo-presets";
import { clampRotation } from "@/components/pose-editor/limits";
import type { CameraAccess, CaptureResult } from "@/components/pose-editor/scene";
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
import { GENERATION_PROVIDER } from "@/lib/providers/types";
import { FRIENDLY, FriendlyError, friendlyMessage, friendlyResponseError } from "@/lib/ui/friendly-error";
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
const PhotoPoseFlow = dynamic(() => import("@/components/pose-editor/photo-pose-flow").then((m) => m.PhotoPoseFlow), { ssr: false });

const WORKSHOP_TABS = [{ id: "character", label: "캐릭터" }, { id: "pose", label: "자세" }, { id: "adjust", label: "세부조정" }] as const;
type WorkshopTab = (typeof WORKSHOP_TABS)[number]["id"];

// useSearchParams needs a Suspense boundary in Next 16.
export default function HomePage() {
  return (
    <Suspense fallback={null}>
      <PoseGenerator />
    </Suspense>
  );
}

// 로컬(IndexedDB) 캐릭터를 피커가 소비하는 shape로 어댑트.
/** Counts one "이 구도로 만들기" for the home rankings (H4/H5); never blocks the workroom. */
const recordedUses = new Set<string>();
function recordCompositionUse(key: string) {
  // The mount effect can run twice (Strict Mode); count one visit once.
  if (recordedUses.has(key)) return;
  recordedUses.add(key);
  setTimeout(() => recordedUses.delete(key), 5_000);
  void fetch("/api/compositions/use", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key }), keepalive: true }).catch(() => undefined);
}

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
  const history = useUndoHistory(pose, setPose);
  const [userId, setUserId] = useState<string | null>(null);
  const [photoRequest, setPhotoRequest] = useState<PhotoPoseRequest | null>(null);
  const initialPoseQuery = searchParams.get("q") ?? "";
  // Opened from a composition link (home feed, saved pose, feed detail): skip the photo entry popup.
  const [arrivedWithComposition] = useState(() => ["preset", "duo", "saved", "from"].some((key) => searchParams.has(key)));
  const [tab, setTab] = useState<WorkshopTab>(searchParams.has("q") ? "pose" : "character");
  const [saveDialog, setSaveDialog] = useState<SavedScene["scope"] | null>(null);
  const cameraAccess = useRef<CameraAccess | null>(null);
  const registerCamera = useCallback((access: CameraAccess) => { cameraAccess.current = access; }, []);
  const [selection, setSelection] = useState<Selection | null>({ figureId: DEFAULT_POSE.figures[0].id, bone: null });
  const [editMode, setEditMode] = useState<EditMode>("bone");
  const [showPoints, setShowPoints] = useState(false);
  const [ikDragging, setIkDragging] = useState(true);
  const [limitJoints, setLimitJoints] = useState(true);
  const [rigHint, setRigHint] = useState<string | null>(null);
  const [extraPrompt, setExtraPrompt] = useState("");
  // The request itself (capture, upload, enqueue) is local; the job after it
  // is followed by the global GenerationProvider, so leaving the page or
  // reloading does not lose it.
  const generation = useGeneration();
  const queryClient = useQueryClient();
  const [requesting, setRequesting] = useState(false);
  /** A request that failed before a job existed, shown on the wait screen. */
  const [requestFailure, setRequestFailure] = useState<string | null>(null);
  const generating = generation.phase === "queued" || generation.phase === "processing";
  const busy = requesting || generating;
  const currentStyle: PaintStyle = pose.style ?? (pose.renderMode === "sketch" ? "line_sketch" : "reference");
  const genStatus: "queued" | "processing" | null = requesting ? "queued" : generating ? (generation.phase as "queued" | "processing") : null;
  const [resultUrl, setResultUrl] = useState<string | null>(null);
  const [resultGenerationId, setResultGenerationId] = useState<string | null>(null);
  const [retryRootId, setRetryRootId] = useState<string | null>(null);
  const [retryRemaining, setRetryRemaining] = useState<number | null>(null);
  const [genError, setGenError] = useState<string | null>(null);
  const [authed, setAuthed] = useState<boolean | null>(null);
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
    if (flag) router.replace("/workshop");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Credits come from the shared cache; a finished generation refreshes it.
  const hydrated = useHydrated();
  const cachedQuota = useQuery({ ...quotaQuery, enabled: authed === true }).data ?? null;
  const savedPoses = useSavedPoses(authed);
  // My finished pictures, only while the save window may show them.
  const myResults = useQuery({ ...galleryQuery, enabled: authed === true && saveDialog !== null }).data ?? [];
  const quota = hydrated ? cachedQuota : null;
  const quotaUnlimited = !!quota?.unlimited;
  const quotaLeft = quota && !quotaUnlimited ? generationsLeft(quota) : null;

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
    // Restoring the saved scene is the starting point, not an undo step.
    history.rebase(next);
    setSelection({ figureId: next.figures[0].id, bone: null });
    // Links from the home page: a composition becomes an undoable change on
    // top of the restored scene; ?photo=1 opens the photo popup.
    const link = { preset: searchParams.get("preset"), duo: searchParams.get("duo") };
    const composed = sceneWithComposition(next, link, () => nanoid(8));
    if (composed) {
      setPose(composed);
      setSelection({ figureId: composed.figures[0].id, bone: null });
      setTab("pose");
      recordCompositionUse(link.preset ? `preset:${link.preset}` : `duo:${link.duo}`);
    }
    // A public saved pose from the home feed.
    const savedId = searchParams.get("saved");
    if (savedId && /^[0-9a-f-]{36}$/i.test(savedId)) {
      void fetch(`/api/saved-poses/${savedId}/public`).then((response) => response.ok ? response.json() : null).then((body) => {
        if (!body?.item) { toast.error("공개된 구도를 찾지 못했어요."); return; }
        setLinkedSaved(body.item);
        setTab("pose");
        recordCompositionUse(`saved:${savedId}`);
      }).catch(() => toast.error("공개된 구도를 불러오지 못했어요."));
    }
    if (searchParams.get("photo") === "1") setPhotoRequest({ id: crypto.randomUUID() });
    // Home's "이 장면 만들기": the description becomes the extra instruction.
    const described = searchParams.get("prompt")?.trim().slice(0, 500);
    if (described) setExtraPrompt(described);
    if (composed || savedId || searchParams.has("photo") || described) router.replace("/workshop");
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
      setUserId(data.user?.id ?? null);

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
        // Shared with the characters page; a migration above changed the list.
        if (mapping.size) invalidateCharacters(queryClient);
        const items: CharacterWithUrls[] = await queryClient.fetchQuery(charactersQuery);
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
          history.rebase(restored);
          setSelection({ figureId: restored.figures[0].id, bone: null });
          setExtraPrompt(pending.extraPrompt);
          toast.info("가입 완료! 요청했던 이미지를 이어서 생성할게요.");
          setResumeArmed(true);
        } else {
          seedFirstCharacter(items);
        }
      } catch (e) {
        toast.error(friendlyMessage(e, FRIENDLY.charactersLoad));
        setCharacters([]);
      }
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

  // Undo can remove the selected figure; fall back to the first one.
  useEffect(() => {
    if (selection && !pose.figures.some((figure) => figure.id === selection.figureId)) setSelection({ figureId: pose.figures[0].id, bone: null });
  }, [pose.figures, selection]);

  const editingLocked = !!resultUrl;
  const { undo: undoEdit, redo: redoEdit } = history;
  // Ctrl/Cmd+Z undo, Ctrl/Cmd+Shift+Z or Ctrl+Y redo, Ctrl/Cmd+V pastes a photo.
  // Text fields keep their own undo and paste; an open dialog keeps the keys.
  useEffect(() => {
    const typing = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
    const dialogOpen = () => !!document.querySelector('[aria-modal="true"]');
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === "s") {
        // Never the browser's "save page"; open the pose save window instead.
        event.preventDefault();
        if (!dialogOpen() && !editingLocked) setSaveDialog("scene");
        return;
      }
      if (!(event.metaKey || event.ctrlKey) || event.altKey || typing(event.target) || dialogOpen() || editingLocked) return;
      const key = event.key.toLowerCase();
      if (key === "z" && !event.shiftKey) { event.preventDefault(); undoEdit(); }
      else if ((key === "z" && event.shiftKey) || key === "y") { event.preventDefault(); redoEdit(); }
    };
    const onPaste = (event: ClipboardEvent) => {
      if (typing(event.target) || editingLocked || dialogOpen()) return;
      const file = imageFileFrom(event.clipboardData);
      if (!file) return;
      event.preventDefault();
      setPhotoRequest({ id: crypto.randomUUID(), file });
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("paste", onPaste);
    return () => { window.removeEventListener("keydown", onKeyDown); window.removeEventListener("paste", onPaste); };
  }, [undoEdit, redoEdit, editingLocked]);

  const selectedFigureId = selection?.figureId ?? null;

  const selectedFigure = useMemo(
    () => pose.figures.find((f) => f.id === selectedFigureId) ?? null,
    [pose.figures, selectedFigureId],
  );

  // The photo review already showed the estimate, so applying replaces the
  // scene's figures in one step and moves the camera to the photo's framing.
  function applyPhotoPose({ analysis, choices, imageAspect }: PhotoPoseApply): boolean {
    const figures = buildPhotoFigures(analysis, choices, pose.figures, imageAspect, () => nanoid(8));
    if (!figures.length) return false;
    notePoseEdit();
    setPose((current) => ({ ...current, figures }));
    setSelection({ figureId: figures[0].id, bone: null });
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

  const applySinglePreset = useCallback((next: UltimateRigPose, id: string) => {
    if (!selectedFigureId) return;
    track("pose_preset_applied", { preset_id: id, preset_type: "single" });
    notePoseEdit();
    updateFigure(selectedFigureId, (figure) => figure.ultimateRigPose ? { ...figure, ultimateRigPose: next } : figure);
  }, [selectedFigureId, notePoseEdit, updateFigure]);

  const applyDuoCard = useCallback((id: string) => {
    if (pose.figures.slice(0, 2).some((figure) => !figure.ultimateRigPose)) {
      toast.info("2인 자세는 새 모델 인물에만 적용할 수 있어요.");
      return;
    }
    applyUltimateDuoPreset(id);
  }, [pose.figures, applyUltimateDuoPreset]);

  // ★내 자세: apply a saved entry by the scope it was saved with.
  const applySavedScene = useCallback((entry: SavedScene) => {
    if (entry.scope === "camera") {
      cameraAccess.current?.restore(entry.camera);
      return;
    }
    notePoseEdit();
    if (entry.scope === "figure") {
      const target = pose.figures.find((figure) => figure.id === selectedFigureId);
      if (!target?.ultimateRigPose) { toast.info("자세를 적용할 새 모델 인물을 선택해 주세요."); return; }
      updateFigure(target.id, (figure) => ({ ...figure, ultimateRigPose: structuredClone(entry.pose), position: [figure.position[0], entry.height, figure.position[2]] }));
      return;
    }
    const known = new Set((characters ?? []).map((character) => character.id));
    const figures = entry.figures.map((figure) => ({ ...structuredClone(figure), id: nanoid(8), characterId: figure.characterId && known.has(figure.characterId) ? figure.characterId : null }));
    setPose((current) => ({ ...current, ...(entry.settings ?? {}), figures }));
    setSelection({ figureId: figures[0].id, bone: null });
  }, [characters, notePoseEdit, pose.figures, selectedFigureId, updateFigure]);

  // Applies a public saved pose opened from the home feed, once loaded.
  const [linkedSaved, setLinkedSaved] = useState<SavedScene | null>(null);
  useEffect(() => {
    if (!linkedSaved) return;
    const entry = linkedSaved;
    queueMicrotask(() => { setLinkedSaved(null); applySavedScene(entry); });
  }, [linkedSaved, applySavedScene]);

  const closeSaveDialog = useCallback(() => setSaveDialog(null), []);
  const nextSaveName = () => `내 자세 ${savedPoses.items.length + 1}`;
  const captureThumb = useCallback(async () => thumbnailFromCapture(captureRef.current?.().dataUrl ?? ""), []);

  async function saveScene({ name, scope, tags, include, ...extras }: SaveSceneRequest): Promise<string | null> {
    let input: SavedSceneInput;
    if (scope === "camera") {
      const camera = cameraAccess.current?.read();
      if (!camera) return "카메라 정보를 읽지 못했어요. 잠시 후 다시 시도해 주세요.";
      input = { name, tags, scope, camera };
    } else if (scope === "figure") {
      if (!selectedFigure?.ultimateRigPose) return "저장할 새 모델 인물을 선택해 주세요.";
      input = { name, tags, scope, pose: selectedFigure.ultimateRigPose, height: selectedFigure.position[1] };
    } else {
      input = {
        name, tags, scope,
        figures: pose.figures.map((figure) => ({ ...figure, characterId: include.characters ? figure.characterId : null })),
        settings: include.settings ? { aspect: pose.aspect, light2d: pose.light2d, renderMode: pose.renderMode, style: pose.style, distortion: pose.distortion } : undefined,
      };
    }
    const failure = await savedPoses.save(input, extras);
    if (failure) return failure;
    setSaveDialog(null);
    toast.success(extras.visibility && extras.visibility !== "private" && savedPoses.inAccount
      ? "저장하고 홈 피드에 공개했어요. ★내 자세에서도 다시 불러올 수 있어요."
      : "저장했어요. 자세 탭의 ★내 자세에서 다시 불러올 수 있어요.");
    return null;
  }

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

  // W7: a starter character becomes the user's own, then goes on the selected figure.
  const [creatingExample, setCreatingExample] = useState<string | null>(null);
  async function startWithExample(example: ExampleCharacter) {
    const target = selectedFigureId ?? pose.figures[0]?.id;
    if (!target || creatingExample) return;
    setCreatingExample(example.id);
    try {
      const created = await createFromExample(example, authed === true);
      if ("images" in created) setCharacters((current) => [...(current ?? []), localToCharacter(created)]);
      else {
        invalidateCharacters(queryClient);
        setCharacters(await queryClient.fetchQuery(charactersQuery));
      }
      updateFigure(target, (figure) => ({ ...figure, characterId: created.id }));
      toast.success(`${example.name}를 내 캐릭터에 추가하고 배정했어요.`);
    } catch (error) {
      toast.error(friendlyMessage(error, FRIENDLY.characterSave));
    } finally {
      setCreatingExample(null);
    }
  }

  const assignCharacter = useCallback(
    (figureId: string, characterId: string) => {
      track("character_selected", {});
      updateFigure(figureId, (f) => ({ ...f, characterId }));
      setSelection((s) => s ?? { figureId, bone: null });
    },
    [updateFigure],
  );

  // Picking a figure as a whole (sidebar slot or its badge on the canvas)
  // selects it and shows the move handle under its feet.
  const [pickedFigureId, setPickedFigureId] = useState<string | null>(null);
  const selectFigure = useCallback((figureId: string) => {
    setSelection({ figureId, bone: null });
    setPickedFigureId(figureId);
  }, []);

  // 관절 모드를 벗어나면 관절 선택을 풀어 피규어 기즈모로 전환한다.
  const changeEditMode = useCallback((next: EditMode) => {
    setEditMode(next);
    if (next !== "bone") setSelection((s) => (s ? { ...s, bone: null } : s));
  }, []);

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

  // Head badges: "피규어 1 · 카일" or "미배정".
  const figureLabels = useMemo(() => Object.fromEntries(pose.figures.map((figure, index) => [figure.id,
    `피규어 ${index + 1} · ${figure.characterId ? (characterById.get(figure.characterId)?.name ?? "미배정") : "미배정"}`])), [pose.figures, characterById]);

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

  // 생성은 비동기 — enqueue까지만 여기서 하고, 이후 상태는 GenerationProvider가
  // 페이지 밖에서도 계속 따라간다. (SDD §4-D3)
  function showResult(result: GenerationResult) {
    setResultUrl(result.resultUrl);
    setResultGenerationId(result.generationId);
    setRetryRootId(result.retryRootId);
    setRetryRemaining(result.retryRemaining);
  }

  async function generate() {
    if (busy) return;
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
      router.push("/login?next=/workshop");
      return;
    }
    // 장면의 모든 피규어에 캐릭터가 배정돼 있어야 한다 — 서버도 같은 규칙으로
    // 400을 돌려주지만, 여기서 먼저 걸러 캡처/업로드를 낭비하지 않는다.
    if (pose.figures.some((f) => !f.characterId)) {
      toast.error("모든 피규어에 캐릭터를 배정하세요");
      return;
    }
    setRequesting(true);
    setRequestFailure(null);
    track("generation_requested", { kind: "pose", provider: GENERATION_PROVIDER, figure_count: pose.figures.length, aspect: pose.aspect, render_mode: pose.renderMode });
    setResultUrl(null);
    setResultGenerationId(null);
    setRetryRootId(null);
    setRetryRemaining(null);
    retryRequestKeyRef.current = null;
    setGenError(null);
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
          provider: GENERATION_PROVIDER,
          poseRenderDataUrl: dataUrl,
          // The capture tints mannequins by figure when there are several.
          pose: { ...pose, mannequinColors: pose.figures.length > 1 },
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
          toast.error("크레딧이 부족해요", {
            description: "무료 크레딧은 마지막 충전 24시간 뒤 10개로 다시 채워져요.",
            duration: 10000,
            action: {
              label: "충전하기",
              onClick: () => router.push("/charge"),
            },
          });
        } else {
          toast.error(friendlyResponseError("generation", r.status, json.code), { duration: 8000 });
        }
        return;
      }
      generation.start(json.generationId);
    } catch (e) {
      track("generation_request_failed", { kind: "pose", stage: "capture_or_network" });
      const msg = friendlyMessage(e, FRIENDLY.busy);
      setGenError(msg);
      setRequestFailure(msg);
    } finally {
      setRequesting(false);
    }
  }

  // Reuse the server-side snapshot, never the current editable scene.
  async function retryQuality() {
    if (busy || !resultGenerationId || !retryRootId || (!retryRemaining && !retryRequestKeyRef.current)) return;
    setRequesting(true);
    setRequestFailure(null);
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
        throw new FriendlyError(friendlyResponseError("generation", r.status, json.code));
      }
      retryRequestKeyRef.current = null;
      generation.start(json.generationId);
    } catch (e) {
      setRequestFailure(friendlyMessage(e, FRIENDLY.busy));
      // A request can fail after consuming an attempt.
      try {
        const r = await fetch(`/api/generations/${retryRootId}`);
        const json = await r.json();
        setRetryRemaining(r.ok && typeof json.retryRemaining === "number" ? json.retryRemaining : null);
      } catch {
        setRetryRemaining(null);
      }
    } finally {
      setRequesting(false);
    }
  }

  async function downloadCapture() {
    try {
      const { dataUrl } = await captureFinal();
      const a = document.createElement("a");
      a.href = dataUrl;
      a.download = "pose-preview.png";
      a.click();
      track("pose_capture_downloaded", { figure_count: pose.figures.length });
    } catch {
      toast.error(FRIENDLY.captureFailed);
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
          onDragOver={(event) => { if (!resultUrl && event.dataTransfer.types.includes("Files")) event.preventDefault(); }}
          onDrop={(event) => {
            if (resultUrl) return;
            const file = imageFileFrom(event.dataTransfer);
            if (!file) return;
            event.preventDefault();
            setPhotoRequest({ id: crypto.randomUUID(), file });
          }}
        >
          <div
            className={[
              "relative h-full w-full overflow-hidden rounded-2xl border border-[var(--border)] bg-black",
              // 결과 뷰: 캔버스 고정 — 포즈/카메라 조작 불가(정적 스냅샷)
              resultUrl ? "pointer-events-none" : "",
            ].join(" ")}
          >
            <PoseScene
              pose={pose}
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
              figureLabels={figureLabels}
              pickedFigureId={pickedFigureId}
              registerCamera={registerCamera}
              onPickFigure={setPickedFigureId}
            />
            {!resultUrl && <div
              aria-label={`출력 프레임 ${aspect}`}
              className="pointer-events-none absolute left-1/2 top-1/2 z-[1] -translate-x-1/2 -translate-y-1/2 border border-white/80 shadow-[0_0_0_9999px_rgba(30,24,36,0.16)]"
              style={{ width: `min(100cqw, calc(100cqh * ${arNum}))`, height: `min(100cqh, calc(100cqw / ${arNum}))` }}
            />}
            <RigCanvasHelp leading={!resultUrl && <>
              <ToolbarButton label="되돌리기 (Ctrl+Z)" icon={<Undo2 size={16} aria-hidden="true" />} onClick={history.undo} disabled={!history.canUndo} />
              <ToolbarButton label="다시 실행 (Ctrl+Y)" icon={<Redo2 size={16} aria-hidden="true" />} onClick={history.redo} disabled={!history.canRedo} />
              <span aria-hidden="true" className="mx-0.5 h-6 w-px self-center bg-white/80" />
              <ToolbarButton strong label="사진에서 자세 가져오기 (Ctrl+V)" icon={<ImagePlus size={16} aria-hidden="true" />} onClick={() => setPhotoRequest({ id: crypto.randomUUID() })} />
            </>} controlsVisible={!resultUrl && pose.figures.some((figure) => !!figure.ultimateRigPose)} showPoints={showPoints} ikDragging={ikDragging} limitJoints={limitJoints} onShowPointsChange={setShowPoints} onIkDraggingChange={setIkDragging} onLimitJointsChange={setLimitJoints} />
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
        <div className="shrink-0 space-y-3 border-b border-[var(--border)] px-4 pb-3 pt-4">
          <h1 className="text-lg font-semibold tracking-tight">포즈 작업실</h1>
          <div role="tablist" aria-label="작업실 메뉴" className="grid grid-cols-3 gap-1 rounded-xl bg-[var(--surface-2)] p-1">
            {WORKSHOP_TABS.map(({ id, label }) => (
              <button key={id} type="button" role="tab" id={`workshop-tab-${id}`} aria-selected={tab === id} aria-controls={`workshop-panel-${id}`} onClick={() => setTab(id)}
                className={`rounded-lg px-2 py-2 text-sm font-semibold transition ${tab === id ? "bg-[var(--surface)] text-[var(--accent)] shadow-sm" : "text-[var(--muted)] hover:text-[var(--foreground)]"}`}>
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          <section role="tabpanel" id="workshop-panel-character" aria-labelledby="workshop-tab-character" hidden={tab !== "character"}>
            <CharacterTab figures={pose.figures} characters={characters ?? []} loading={characters === null} selectedFigureId={selectedFigureId}
              onSelectFigure={selectFigure} onAddFigure={addFigure} onRemoveFigure={removeFigure} onAssignCharacter={assignCharacter}
              onUseExample={(example) => void startWithExample(example)} creatingExample={creatingExample} />
          </section>
          <section role="tabpanel" id="workshop-panel-pose" aria-labelledby="workshop-tab-pose" hidden={tab !== "pose"}>
            <PoseTab
              canApplySingle={!!selectedFigure?.ultimateRigPose}
              initialQuery={initialPoseQuery}
              onApplySingle={applySinglePreset}
              onApplyDuo={applyDuoCard}
              onApplySaved={applySavedScene}
              saved={savedPoses.items}
              onRemoveSaved={(id) => void savedPoses.remove(id)}
              legacy={selectedFigure && !selectedFigure.ultimateRigPose ? <div className="space-y-3">
                <PosePresets currentBones={selectedFigure.bones} onApplyPreset={applyPresetById} onApplyBones={applyBones} />
                {pose.figures.length >= 2 && !pose.figures.some((figure) => figure.ultimateRigPose) && <DuoPresetsPanel figureCount={pose.figures.length} onApply={applyDuoPreset} />}
              </div> : undefined}
            />
            <Button variant="secondary" type="button" className="mt-4 w-full" onClick={downloadCapture}><Camera /> 캔버스 캡처</Button>
          </section>
          <section role="tabpanel" id="workshop-panel-adjust" aria-labelledby="workshop-tab-adjust" hidden={tab !== "adjust"} className="space-y-5">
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
            <section aria-label="인물 배치" className="space-y-3">
              <h2 className="text-sm font-semibold">인물 배치</h2>
              <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="배치할 피규어">
                {pose.figures.map((figure, index) => (
                  <button key={figure.id} type="button" role="radio" aria-checked={figure.id === selectedFigureId} onClick={() => selectFigure(figure.id)}
                    className={`rounded-full px-3 py-1.5 text-xs transition ${figure.id === selectedFigureId ? "bg-[var(--accent)] font-semibold text-[var(--accent-fg)]" : "bg-[var(--surface-2)] text-[var(--muted)] hover:text-[var(--foreground)]"}`}>
                    {figureLabels[figure.id] ?? `피규어 ${index + 1}`}
                  </button>
                ))}
              </div>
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
            </section>
            <section aria-label="렌즈 왜곡" className="space-y-2">
              <h2 className="flex items-center gap-1.5 text-sm font-semibold"><Camera size={15} aria-hidden="true" /> 렌즈 왜곡</h2>
              <DistortionPanel value={pose.distortion} onChange={(d) => setPose((p) => ({ ...p, distortion: d }))} capture={rawCapture} />
            </section>
            <section aria-label="비율" className="space-y-2">
              <h2 className="flex items-center gap-1.5 text-sm font-semibold"><Frame size={15} aria-hidden="true" /> 비율</h2>
              <CanvasSizeSelector value={aspect} onChange={(a: CanvasAspect) => setPose((p) => ({ ...p, aspect: a }))} />
            </section>
            <section aria-label="조명" className="space-y-2">
              <h2 className="flex items-center gap-1.5 text-sm font-semibold"><Lightbulb size={15} aria-hidden="true" /> 조명</h2>
              <LightPresets light={pose.light2d} disabled={pose.renderMode === "sketch"} onChange={(l) => setPose((p) => ({ ...p, light2d: l }))} />
              <LightPad2D
                light={pose.light2d}
                onChange={(l) => setPose((p) => ({ ...p, light2d: l }))}
                disabled={pose.renderMode === "sketch"}
                disabledNote="라인 스케치에서는 조명이 결과물에 적용되지 않아요. 아래 그림 스타일에서 다른 스타일을 고르면 적용돼요."
              />
            </section>
          </section>
        </div>

        {/* Persistent action footer */}
        <div className="shrink-0 space-y-2 border-t border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-semibold"><Palette size={13} aria-hidden="true" /> 그림 스타일</span>
            <span className="text-xs font-medium text-[var(--accent)]">{PAINT_STYLES[currentStyle].label}</span>
          </div>
          <StylePicker value={currentStyle} disabled={busy}
            onChange={(style) => setPose((p) => ({ ...p, style, renderMode: renderModeForStyle(style) }))} />
          {authed && !demo && <HourlyUsage kind="generation" />}
          {(demo || authed === false || (!quotaUnlimited && quotaLeft !== null)) && (
            <p className="text-[10px] text-[var(--muted)]">{demo ? "🎬 시연 모드 — 크레딧 차감 없음" : authed === false ? "가입하면 24시간마다 무료 10회 생성" : `남은 생성 ${quotaLeft}회 · 1회 ${quota?.cost ?? 1}크레딧`}</p>
          )}
          {authed && !demo && !quotaUnlimited && quotaLeft === 0 && (
            <Link href="/charge" className="block">
              <Button variant="secondary" className="w-full">
                <CreditCard /> 크레딧 충전하기
              </Button>
            </Link>
          )}
          <Button variant="secondary" type="button" className="w-full" onClick={() => setSaveDialog("scene")}>
            <Save /> 자세 저장 <kbd className="ml-1 rounded border border-[var(--border)] bg-[var(--background)] px-1.5 text-[10px] font-normal text-[var(--muted)]">Ctrl+S</kbd>
          </Button>
          <GenerationAction extraPrompt={extraPrompt} onExtraPromptChange={setExtraPrompt} busy={busy} genStatus={genStatus} genError={genError} onGenerate={() => void generate()} onRetry={() => { track("generation_retry_requested", { kind: "pose" }); void generate(); }} />
        </div>
      </aside>
      {(requesting || requestFailure || (generation.active && !generation.active.hidden)) && (
        <BusyOverlay
          title="이미지를 만들고 있어요"
          detail={generation.phase === "processing" ? "AI가 그림을 그리고 있어요" : generating ? "순서를 기다리고 있어요" : "장면을 준비하고 있어요"}
          expected="보통 1~2분"
          finish={requesting ? null : requestFailure ? {
            tone: "failed",
            title: "이미지를 만들지 못했어요",
            message: requestFailure,
            action: <Button type="button" variant="secondary" onClick={() => setRequestFailure(null)}>확인</Button>,
          } : generation.phase === "done" && generation.result ? {
            tone: "done",
            title: "이미지가 완성됐어요!",
            action: <Button type="button" onClick={() => { showResult(generation.result!); generation.dismiss(); }}>결과 보러 가기</Button>,
          } : generation.phase === "failed" ? {
            tone: "failed",
            title: "이미지를 만들지 못했어요",
            message: generation.failure ?? undefined,
            action: <Button type="button" variant="secondary" onClick={generation.dismiss}>확인</Button>,
          } : generation.stillRunning ? {
            tone: "done",
            title: "아직 만들고 있어요",
            message: "평소보다 오래 걸리고 있어요. 장면으로 돌아가 있어도 완성되면 알려 드릴게요.",
            action: <Button type="button" variant="secondary" onClick={generation.hide}>장면으로 돌아가기</Button>,
          } : null}
        />
      )}
      {saveDialog && <SaveSceneDialog initialScope={saveDialog} canSaveFigure={!!selectedFigure?.ultimateRigPose} defaultName={nextSaveName()}
        inAccount={savedPoses.inAccount} collections={savedPoses.collections} results={myResults} captureThumb={captureThumb} onSave={saveScene} onClose={closeSaveDialog} />}
      <PhotoPoseFlow authenticated={authed} userId={userId} characters={characters ?? []} currentCharacterIds={pose.figures.map((figure) => figure.characterId)} request={photoRequest} suppressIntro={arrivedWithComposition} onApply={applyPhotoPose} />
    </main>
  );
}
