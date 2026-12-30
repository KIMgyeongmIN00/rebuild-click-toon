"use client";
import { useT } from "@/lib/i18n/client";
import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { nanoid } from "nanoid";
import { toast } from "@/lib/ui/toast";
import { ChevronLeft, ChevronRight, CreditCard, Camera, Save } from "lucide-react";
import { Button, ButtonLink } from "@/components/ui/button";
import { GenerationDrawer } from "@/components/pose-editor/workshop/generation-drawer";
import { ResultToolbar, downloadAsPng } from "@/components/pose-editor/workshop/result-toolbar";
import { BusyOverlay } from "@/components/pose-editor/busy-overlay";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useGeneration, type GenerationResult } from "@/components/generation-provider";
import { charactersQuery, drawingStylesQuery, galleryQuery, invalidateCharacters, policyQuery, queryKeys, quotaQuery } from "@/lib/data/queries";
import { generationsLeft, returnHours } from "@/lib/quota";
import { DEFAULT_POLICY } from "@/lib/service-policy";
import { useHydrated } from "@/lib/ui/use-hydrated";
import { HourlyUsage } from "@/components/pose-editor/hourly-usage";
import { WorkshopCanvas } from "@/components/pose-editor/workshop/workshop-canvas";
import { WorkshopFallback } from "@/components/pose-editor/workshop/workshop-loading";
import { AdjustTab } from "@/components/pose-editor/workshop/adjust-tab";
import { createUltimateRigPose } from "@/lib/pose/ultimate-rig";
import type { PhotoPoseApply, PhotoPoseRequest } from "@/components/pose-editor/photo-pose-flow";
import { imageFileFrom } from "@/lib/ui/image-file";
import { useUndoHistory } from "@/lib/ui/use-undo-history";
import { createOverlayLink } from "@/components/pose-editor/workshop/joint-overlay";
import { DEFAULT_GIZMO, type GizmoMode } from "@/components/pose-editor/workshop/gizmo-bar";
import { LIMB_LABEL, NO_PINS, withoutPins, type FigurePins, type PinMap } from "@/lib/pose/ultimate-rig-pins";
import type { UltimateEffector } from "@/lib/pose/ultimate-rig-ik";
import { buildPhotoFigures } from "@/lib/pose/photo-scene";
import { photoCameraState } from "@/lib/pose/photo-camera";
import { generationPose } from "@/lib/pose/capture-snapshot";
import { cameraRestoreQueue, feedResultCamera, savedSceneCamera } from "@/lib/pose/camera-restore";
import { isSceneEdited, resumeErrorMessage, resumedPose, type ResumeSnapshot } from "@/lib/pose/resume-scene";
import { figuresOutOfFrame } from "@/lib/pose/frame-check";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { useUnloadGuard } from "@/lib/ui/use-unload-guard";
import { sceneWithComposition } from "@/lib/pose/home-compositions";
import { createFromExample, type ExampleCharacter } from "@/lib/characters/examples";
import { CharacterTab } from "@/components/pose-editor/workshop/character-tab";
import { PoseTab } from "@/components/pose-editor/workshop/pose-tab";
import { ResumeGenerationDialog } from "@/components/pose-editor/workshop/resume-generation-dialog";
import { SaveSceneDialog, type SaveSceneRequest } from "@/components/pose-editor/workshop/save-scene-dialog";
import type { SavedScene, SavedSceneInput } from "@/lib/pose/saved-scenes";
import { thumbnailFromCapture, useSavedPoses } from "@/lib/pose/use-saved-poses";
import { PAINT_STYLE_IDS, DEFAULT_STYLE, currentStyleOf, renderModeForStyle, type PaintStyle } from "@/lib/pose/paint-styles";
import type { FeedDetail } from "@/lib/feed/types";
import type { UltimateRigPose } from "@/lib/pose/ultimate-rig";
import type { EditMode } from "@/components/pose-editor/figure-controls";
import { PosePresets } from "@/components/pose-editor/pose-presets";
import { ResultRatingPopup } from "@/components/result-feedback";
import { FirstVisitGuide } from "@/components/pose-editor/workshop/first-visit-guide";
import { PanelResizer } from "@/components/pose-editor/workshop/panel-resizer";
import { readPanelWidth, savePanelWidth } from "@/lib/pose/panel-width";
import { DuoPresetsPanel } from "@/components/pose-editor/duo-presets-panel";
import { ULTIMATE_DUO_PRESETS } from "@/components/pose-editor/ultimate-duo-presets";
import { PRESETS, applyPreset } from "@/components/pose-editor/presets";
import {
  DUO_PRESETS,
  placementToFigurePatch,
} from "@/components/pose-editor/duo-presets";
import { clampRotation } from "@/components/pose-editor/limits";
import type { CameraAccess, CaptureResult, CaptureScene } from "@/components/pose-editor/scene";
import { browserSupabase } from "@/lib/supabase/browser";
import {
  listLocalCharacters,
  type LocalCharacter,
} from "@/lib/local/characters";
import {
  remapFigureCharacters,
  savePendingGeneration,
  posesOf,
  takePendingGeneration,
  type SceneSource,
} from "@/lib/local/pending";
import { takeQuickMake, type QuickMake } from "@/lib/local/quick-make";
import { syncLocalCharactersToServer } from "@/lib/local/sync";
import { isDemoUi } from "@/lib/demo-client";
import {
  CANVAS_SIZES,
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
import { generationConfirm } from "@/lib/ui/generation-confirm";
import { withTimeout } from "@/lib/ui/with-timeout";
import { loadPose, savePose } from "@/lib/pose/storage";
import { track } from "@/lib/analytics/browser";
import { ChoiceButton } from "@/components/ui/choice-button";

const CAPTURE_NOT_READY = "3D 장면을 불러오는 중이에요. 잠시 후 다시 시도해 주세요.";
/** The wait screen cannot be closed while a request is on its way, so it gives up after this. */
const REQUEST_TIMEOUT_MS = 90_000;

const PoseDebugPanel = dynamic(() =>
  import("@/components/pose-editor/pose-debug-panel").then((m) => m.PoseDebugPanel),
);
const PhotoPoseFlow = dynamic(() => import("@/components/pose-editor/photo-pose-flow").then((m) => m.PhotoPoseFlow), { ssr: false });

const WORKSHOP_TABS = [{ id: "character", label: "캐릭터" }, { id: "pose", label: "자세" }, { id: "adjust", label: "세부조정" }] as const;
type WorkshopTab = (typeof WORKSHOP_TABS)[number]["id"];

// useSearchParams needs a Suspense boundary in Next 16.
/** Whether a Korean word ends in a final consonant (받침), for 을/를. */
function hasFinalConsonant(word: string) {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  return code >= 0 && code <= 11171 && code % 28 !== 0;
}

export default function HomePage() {
  return (
    <Suspense fallback={<WorkshopFallback />}>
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

/** The undo history's state: the pose and the pins, compared by reference. */
function sameEditorState(a: { pose: PoseState; pins: PinMap }, b: { pose: PoseState; pins: PinMap }) {
  return a.pose === b.pose && a.pins === b.pins;
}

function PoseGenerator() {
  const t = useT();
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialCharId = searchParams.get("character");

  const [characters, setCharacters] = useState<CharacterWithUrls[] | null>(
    null,
  );
  const [pose, setPose] = useState<PoseState>(DEFAULT_POSE);
  // 손·발 고정 (editor state, never saved): undo and redo carry them with the pose.
  const [pins, setPins] = useState<PinMap>(NO_PINS);
  const editorState = useMemo(() => ({ pose, pins }), [pose, pins]);
  const restoreEditorState = useCallback((next: { pose: PoseState; pins: PinMap }) => { setPose(next.pose); setPins(next.pins); }, []);
  const history = useUndoHistory(editorState, restoreEditorState, sameEditorState);
  // Q/W/E (editor state, never saved): the canvas and the joint card follow it.
  const [gizmo, setGizmo] = useState<GizmoMode>(DEFAULT_GIZMO);
  // The canvas's joint overlay, shared with the joint card (live positions, typed moves, pins).
  const [overlayLink] = useState(createOverlayLink);
  const [userId, setUserId] = useState<string | null>(null);
  const [photoRequest, setPhotoRequest] = useState<PhotoPoseRequest | null>(null);
  const initialPoseQuery = searchParams.get("q") ?? "";
  // Opened from a composition link (home feed, saved pose, feed detail): skip the photo entry popup.
  const [arrivedWithComposition] = useState(() => ["preset", "duo", "saved", "from", "resume"].some((key) => searchParams.has(key)));
  const [tab, setTab] = useState<WorkshopTab>(searchParams.has("q") ? "pose" : "character");
  const [saveDialog, setSaveDialog] = useState<SavedScene["scope"] | null>(null);
  const cameraAccess = useRef<CameraAccess | null>(null);
  // Cameras loaded before the 3D scene is ready wait here for its access.
  const [cameraQueue] = useState(() => cameraRestoreQueue<CameraAccess>());
  const registerCamera = useCallback((access: CameraAccess) => { cameraAccess.current = access; cameraQueue.register(access); }, [cameraQueue]);
  const [selection, setSelection] = useState<Selection | null>({ figureId: DEFAULT_POSE.figures[0].id, bone: null });
  const [editMode, setEditMode] = useState<EditMode>("bone");
  // Joint points are on by default (2026-12-09); knuckles only on request or for the selected hand.
  const [showPoints, setShowPoints] = useState(true);
  const [showFingerPoints, setShowFingerPoints] = useState(false);
  const [ikDragging, setIkDragging] = useState(true);
  const [limitJoints, setLimitJoints] = useState(true);
  const changeLimitJoints = useCallback((enabled: boolean) => {
    setLimitJoints(enabled);
    if (!enabled) toast.info(t("관절 회전 제한을 껐어요"), { description: t("관절이 부자연스럽게 꺾일 수 있어요. 지금 자세는 그대로예요.") });
  }, [t]);
  // PC only: the panel folds into a 52px bar so the canvas gets the width. Not saved.
  const [panelCollapsed, setPanelCollapsed] = useState(false);
  const [entryClear, setEntryClear] = useState(false);
  // Read after hydration: the server does not know it. Null keeps the layout's own width.
  const [panelWidth, setPanelWidth] = useState<number | null>(null);
  useEffect(() => { setPanelWidth(readPanelWidth()); }, []);
  const changePanelWidth = (width: number | null) => { setPanelWidth(width); savePanelWidth(width); };
  const collapseButton = useRef<HTMLButtonElement>(null);
  const expandButton = useRef<HTMLButtonElement>(null);
  const togglePanel = (collapsed: boolean) => {
    setPanelCollapsed(collapsed);
    // Keep the keyboard on the button that undoes it.
    requestAnimationFrame(() => (collapsed ? expandButton : collapseButton).current?.focus());
  };
  const [extraPrompt, setExtraPrompt] = useState("");
  // The request itself (capture, upload, enqueue) is local; the job after it
  // is followed by the global GenerationProvider, so leaving the page or
  // reloading does not lose it.
  const generation = useGeneration();
  const queryClient = useQueryClient();
  const [requesting, setRequesting] = useState(false);
  // From the press until the request is sent or dropped; capture and the
  // confirmation come before `requesting`.
  const startingRef = useRef(false);
  const { confirm, dialog: confirmDialog } = useConfirm();
  // While a request is on its way and no job id has come back, closing or
  // reloading the tab could lose whether it was accepted. Once accepted, the
  // GenerationProvider has the id stored and restores it, so no guard.
  useUnloadGuard(requesting);
  /** A request that failed before a job existed, shown on the wait screen. */
  const [requestFailure, setRequestFailure] = useState<string | null>(null);
  const generating = generation.phase === "queued" || generation.phase === "processing";
  const busy = requesting || generating;
  const busyRef = useRef(busy);
  useEffect(() => { busyRef.current = busy; }, [busy]);
  const currentStyle = currentStyleOf(pose.style, pose.renderMode);
  const genStatus: "queued" | "processing" | null = requesting ? "queued" : generating ? (generation.phase as "queued" | "processing") : null;
  const [resultUrl, setResultUrl] = useState<string | null>(null);
  const [resultGenerationId, setResultGenerationId] = useState<string | null>(null);
  // Result view (11-26 plan B): the latest result laid over the output frame, toggled by the eye icon.
  const [resultShown, setResultShown] = useState(false);
  const [resultAspect, setResultAspect] = useState<string | null>(null);
  const shownPoseRef = useRef<unknown>(null);
  const requestedAspectRef = useRef<string | null>(null);
  const [retryRootId, setRetryRootId] = useState<string | null>(null);
  const [retryRemaining, setRetryRemaining] = useState<number | null>(null);
  const [genError, setGenError] = useState<string | null>(null);
  const [authed, setAuthed] = useState<boolean | null>(null);
  // After logging in with a scene saved from a visitor's "이 자세로 그림 만들기": ask before generating.
  const [resumeOffer, setResumeOffer] = useState(false);
  // A public saved pose opened from the home feed, applied once loaded (effect below).
  const [linkedSaved, setLinkedSaved] = useState<SavedScene | null>(null);
  // The public work this scene came from, sent with a generation so its author gets the count.
  const sourceRef = useRef<SceneSource | null>(null);
  useEffect(() => { if (sourceRef.current && sourceRef.current.scene === null && !linkedSaved) sourceRef.current.scene = posesOf(pose); }, [pose, linkedSaved]);
  const [demo, setDemo] = useState(false);
  const captureRef = useRef<CaptureScene>(() => null);
  const retryRequestKeyRef = useRef<string | null>(null);
  // Mirrors whether a retry key is held, for rendering (refs are not read during render).
  const [retryKeyHeld, setRetryKeyHeld] = useState(false);
  const holdRetryKey = (key: string | null) => { retryRequestKeyRef.current = key; setRetryKeyHeld(!!key); };
  const bootRef = useRef(false);
  // 작업실에서 이어하기(?resume=): the latest scene and instruction, read when the work arrives.
  const sceneRef = useRef({ pose, extraPrompt });
  useEffect(() => { sceneRef.current = { pose, extraPrompt }; }, [pose, extraPrompt]);
  // "이대로 만들기": the choice left by the window (undefined: not looked yet), and whether its scene waits to be drawn.
  const quickRef = useRef<QuickMake | null | undefined>(undefined);
  const [quickMaking, setQuickMaking] = useState(false);
  const resumeStartedRef = useRef<string | null>(null);
  // Set once a work's scene is applied: its unassigned figures (deleted characters) stay empty.
  const resumedRef = useRef(false);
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
    if (flag === "on") toast.success(t("시연 모드 ON — 이 브라우저만 무제한·지정 이미지"));
    else if (flag === "off") toast.info(t("시연 모드 OFF — 실제 파이프라인으로 복귀"));
    if (flag) router.replace("/workshop");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Credits come from the shared cache; a finished generation refreshes it.
  const hydrated = useHydrated();
  const policy = useQuery({ ...policyQuery, enabled: authed === false }).data ?? DEFAULT_POLICY;
  const cachedQuota = useQuery({ ...quotaQuery, enabled: authed === true }).data ?? null;
  // 내 그림체: one that is no longer in the list (deleted, or another account's) counts as not chosen.
  const drawingStyles = useQuery({ ...drawingStylesQuery, enabled: authed === true }).data;
  const ownStyleId = !drawingStyles || drawingStyles.items.some((item) => item.id === pose.drawingStyleId) ? pose.drawingStyleId : undefined;
  const ownStyles = drawingStyles?.available ? { items: drawingStyles.items, selected: ownStyleId ?? null } : undefined;
  const savedPoses = useSavedPoses(authed);
  // My finished pictures, only while the save window may show them.
  const myResults = useInfiniteQuery({ ...galleryQuery, enabled: authed === true && saveDialog !== null }).data?.pages[0]?.items ?? [];
  const quota = hydrated ? cachedQuota : null;
  const quotaUnlimited = !!quota?.unlimited;
  const quotaLeft = quota && !quotaUnlimited ? generationsLeft(quota) : null;

  /**
   * Opens one of my generations (QA-12). Read-only: the route never creates,
   * retries or charges. Replacing an edited scene asks first; the new scene is
   * a normal edit, so undo brings the previous one back. The camera goes to
   * the live view (QA-03), which undo does not move.
   */
  async function openResume(id: string) {
    const response = await fetch(`/api/generations/${id}/scene`, { cache: "no-store" }).catch(() => null);
    const body: { scene?: ResumeSnapshot; code?: string } | null = response ? await response.json().catch(() => null) : null;
    const snapshot = response?.ok ? body?.scene : null;
    if (!snapshot) { toast.error(resumeErrorMessage(response?.status ?? 0, body?.code)); return; }
    const current = sceneRef.current;
    if (isSceneEdited(current.pose, current.extraPrompt) && !(await confirm({
      title: t("지금 장면을 이 작품의 장면으로 바꿀까요?"),
      description: t("바꾼 뒤에도 실행 취소로 지금 자세를 되돌릴 수 있어요."),
      confirmLabel: t("장면 바꾸기"),
      cancelLabel: t("지금 장면 유지"),
    }))) return;
    resumedRef.current = true;
    setPose((latest) => resumedPose(latest, snapshot));
    cameraQueue.restore(snapshot.camera);
    setExtraPrompt(snapshot.extraPrompt);
    setSelection({ figureId: snapshot.pose.figures[0].id, bone: null });
    if (snapshot.unassigned) {
      setTab("character");
      toast.warning(FRIENDLY.deletedCharacter);
    } else {
      setTab("pose");
      toast.success(t("작품의 장면을 불러왔어요."));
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
    setPins(NO_PINS);
    // Restoring the saved scene is the starting point, not an undo step.
    history.rebase({ pose: next, pins: NO_PINS });
    setSelection({ figureId: next.figures[0].id, bone: null });
    // "이대로 만들기" on a public work: its scene on the default settings, my characters, then generate.
    if (quickRef.current === undefined) quickRef.current = searchParams.get("make") === "1" ? takeQuickMake() : null;
    const quick = quickRef.current;
    const cast = (scene: PoseState): PoseState => quick ? { ...scene, figures: scene.figures.map((figure, index) => ({ ...figure, characterId: quick.characterIds[index] ?? quick.characterIds[0] })) } : scene;
    // Links from the home page: a composition becomes an undoable change on
    // top of the restored scene; ?photo=1 opens the photo popup.
    const link = { preset: searchParams.get("preset"), duo: searchParams.get("duo") };
    const composed = sceneWithComposition(quick ? DEFAULT_POSE : next, link, () => nanoid(8));
    if (composed) {
      setPose(cast(composed));
      if (quick) { setExtraPrompt(""); setQuickMaking(true); }
      setSelection({ figureId: composed.figures[0].id, bone: null });
      setTab("pose");
      recordCompositionUse(link.preset ? `preset:${link.preset}` : `duo:${link.duo}`);
    }
    // A public saved pose from the home feed.
    const savedId = searchParams.get("saved");
    if (savedId && /^[0-9a-f-]{36}$/i.test(savedId)) {
      void fetch(`/api/saved-poses/${savedId}/public`).then((response) => response.ok ? response.json() : null).then((body) => {
        if (!body?.item) { toast.error(FRIENDLY.sharedMissing); return; }
        sourceRef.current = { kind: "pose", id: savedId, mode: "composition", scene: null };
        setLinkedSaved(body.item);
        setTab("pose");
        recordCompositionUse(`saved:${savedId}`);
      }).catch(() => toast.error(FRIENDLY.sharedLoad));
    }
    // A public result from the feed: its composition, or (mode=full) its settings and extra instruction too.
    // Characters stay unassigned so the user puts their own in.
    const fromId = searchParams.get("from");
    const fullSettings = searchParams.get("mode") === "full";
    if (fromId && /^[0-9a-f-]{36}$/i.test(fromId)) {
      void fetch(`/api/feed/${fromId}`).then((response) => response.ok ? response.json() : null).then((body: { item?: FeedDetail } | null) => {
        const item = body?.item;
        if (!item || item.kind !== "result" || !item.figures.length) { toast.error(FRIENDLY.sharedMissing); return; }
        setPose((latest) => {
          const current = quick ? DEFAULT_POSE : latest;
          const next: PoseState = cast({
            ...current,
            figures: item.figures.slice(0, 2).map((figure) => ({ ...figure, characterId: null })),
            aspect: item.settings.aspect ?? current.aspect,
          });
          if (!fullSettings) return next;
          const style = item.settings.style ? currentStyleOf(item.settings.style, item.settings.renderMode ?? undefined) : next.style;
          return {
            ...next, style, drawingStyleId: undefined, renderMode: style ? renderModeForStyle(style) : (item.settings.renderMode ?? next.renderMode),
            background: item.settings.background ?? next.background,
            light2d: item.settings.light ?? next.light2d, distortion: item.settings.distortion ?? next.distortion,
          };
        });
        sourceRef.current = { kind: "result", id: fromId, mode: fullSettings ? "full" : "composition", scene: null };
        // The shared framing goes to the live camera (the canvas camera prop
        // applies only at mount); results without one open with the default.
        cameraQueue.restore(feedResultCamera(item.camera));
        setSelection({ figureId: item.figures[0].id, bone: null });
        if (quick) setExtraPrompt(quick.instruction ? item.extraPrompt ?? "" : "");
        else if (fullSettings && item.extraPrompt) setExtraPrompt(item.extraPrompt);
        setTab("character");
        if (quick) setQuickMaking(true);
        else toast.success(fullSettings ? t("구도와 생성 설정을 불러왔어요. 캐릭터를 골라 주세요.") : t("구도를 불러왔어요. 캐릭터를 골라 주세요."));
        recordCompositionUse(`result:${fromId}`);
      }).catch(() => toast.error(FRIENDLY.sharedLoad));
    }
    // An operator example's full link: the composition plus its drawing style.
    const linkedStyle = searchParams.get("style");
    if (linkedStyle && (PAINT_STYLE_IDS as readonly string[]).includes(linkedStyle)) {
      const style = currentStyleOf(linkedStyle as PaintStyle);
      setPose((current) => ({ ...current, style, drawingStyleId: undefined, renderMode: renderModeForStyle(style) }));
    }
    // 내 그림체 → "포즈 작업실에서 쓰기": the scene stays, only the style changes.
    const linkedOwnStyle = searchParams.get("drawingStyle");
    if (linkedOwnStyle && /^[0-9a-f-]{36}$/i.test(linkedOwnStyle)) setPose((current) => ({ ...current, drawingStyleId: linkedOwnStyle }));
    if (searchParams.get("photo") === "1") setPhotoRequest({ id: crypto.randomUUID() });
    // Home's "이 장면 만들기": the description becomes the extra instruction.
    const described = searchParams.get("prompt")?.trim().slice(0, 500);
    if (described) setExtraPrompt(described);
    // 내 작품 → "작업실에서 이어하기": the owner's own work, its whole scene and settings.
    const resumeId = searchParams.get("resume");
    if (resumeId && /^[0-9a-f-]{36}$/i.test(resumeId) && resumeStartedRef.current !== resumeId) {
      resumeStartedRef.current = resumeId;
      sourceRef.current = null;
      void openResume(resumeId);
    }
    if (resumeId || composed || savedId || fromId || linkedStyle || linkedOwnStyle || searchParams.has("photo") || described) router.replace("/workshop");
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
    if (!first || resumedRef.current) return;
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
        // A character still being drawn has no picture to generate from.
        const items: CharacterWithUrls[] = (await queryClient.fetchQuery(charactersQuery)).filter((c) => !c.pending);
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
          setPins(NO_PINS);
          history.rebase({ pose: restored, pins: NO_PINS });
          setSelection({ figureId: restored.figures[0].id, bone: null });
          setExtraPrompt(pending.extraPrompt);
          sourceRef.current = pending.source ?? null;
          // Never spend a generation on the member's behalf: ask first.
          setResumeOffer(true);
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


  // Any change to the scene (mannequin, camera-framed settings, aspect) turns the result view off;
  // it does not come back by itself when the change ends.
  useEffect(() => {
    if (resultShown && shownPoseRef.current !== pose) setResultShown(false);
  }, [pose, resultShown]);
  const resultMatchesAspect = !!resultUrl && resultAspect === pose.aspect;
  const resultVisible = resultShown && resultMatchesAspect;
  function toggleResult() {
    if (!resultMatchesAspect) return;
    shownPoseRef.current = pose;
    setResultShown((shown) => !shown);
  }
  // Downloads are named after the characters with a running number: 카일-1.png, 카일-2.png …
  function resultFileName() {
    const names = [...new Set(pose.figures.flatMap((figure) => {
      const name = figure.characterId ? characters?.find((character) => character.id === figure.characterId)?.name : null;
      return name ? [name] : [];
    }))];
    const base = (names.join("_") || t("클릭툰")).replace(/[\\/:*?"<>|]+/g, "").slice(0, 40) || t("클릭툰");
    const key = `clicktoon:download-count:${base}`;
    let next = 1;
    try { next = (Number(window.localStorage.getItem(key)) || 0) + 1; window.localStorage.setItem(key, String(next)); } catch { /* storage blocked: start from 1 */ }
    return `${base}-${next}.png`;
  }

  // Undo can remove the selected figure; fall back to the first one.
  useEffect(() => {
    if (selection && !pose.figures.some((figure) => figure.id === selection.figureId)) setSelection({ figureId: pose.figures[0].id, bone: null });
  }, [pose.figures, selection]);

  const { undo: undoEdit, redo: redoEdit } = history;
  // Ctrl/Cmd+Z undo, Ctrl/Cmd+Shift+Z or Ctrl+Y redo, Ctrl/Cmd+V pastes a photo.
  // Text fields keep their own undo and paste; an open dialog keeps the keys.
  // Read from `event.code`, so a Korean IME (ㅋ·ㅛ·ㄴ) still undoes, redoes and saves.
  useEffect(() => {
    const letter = (event: KeyboardEvent) => event.code.startsWith("Key") ? event.code.slice(3).toLowerCase() : event.key.toLowerCase();
    const typing = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
    const dialogOpen = () => !!document.querySelector('[aria-modal="true"]');
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && letter(event) === "s") {
        // Never the browser's "save page"; open the pose save window instead.
        event.preventDefault();
        if (!dialogOpen()) setSaveDialog("scene");
        return;
      }
      if (!(event.metaKey || event.ctrlKey) || event.altKey || typing(event.target) || dialogOpen()) return;
      const key = letter(event);
      if (key === "z" && !event.shiftKey) { event.preventDefault(); undoEdit(); }
      else if ((key === "z" && event.shiftKey) || key === "y") { event.preventDefault(); redoEdit(); }
    };
    const onPaste = (event: ClipboardEvent) => {
      if (typing(event.target) || dialogOpen()) return;
      const file = imageFileFrom(event.clipboardData);
      if (!file) return;
      event.preventDefault();
      setPhotoRequest({ id: crypto.randomUUID(), file });
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("paste", onPaste);
    return () => { window.removeEventListener("keydown", onKeyDown); window.removeEventListener("paste", onPaste); };
  }, [undoEdit, redoEdit]);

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
    // The photo's height angle, lens and composition, kept through the review, take effect back in the workroom.
    const view = cameraAccess.current?.read();
    const size = CANVAS_SIZES[pose.aspect];
    const frameAspect = size.w / size.h;
    const people = analysis.people.filter((_, index) => choices[index]?.include);
    const camera = view && photoCameraState(analysis.camera, figures.map((figure, index) => ({ figure, screen: people[index].screen })), {
      fov: view.fov, frameAspect, viewAspect: cameraAccess.current?.viewAspect() ?? frameAspect, imageAspect,
    });
    if (camera) cameraAccess.current?.restore(camera);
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
        toast.info(t("상대역 피규어를 추가했어요"), {
          description: t("장면 구성에서 캐릭터를 배정해주세요."),
        });
    },
    [pose.figures.length, t],
  );

  const applyUltimateDuoPreset = useCallback((id: string) => {
    const preset = ULTIMATE_DUO_PRESETS.find((item) => item.id === id);
    if (!preset || pose.figures.slice(0, 2).some((figure) => !figure.ultimateRigPose)) return;
    const needsPartner = pose.figures.length < 2;
    const partnerId = nanoid(8);
    track("pose_preset_applied", { preset_id: id, preset_type: "duo" });
    if (needsPartner) track("figure_added", { figure_count: 2, via: "duo_preset" });
    notePoseEdit();
    setPins((current) => withoutPins(current, pose.figures.slice(0, 2).map((figure) => figure.id)));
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
    if (needsPartner) toast.info(t("상대역 피규어를 추가했어요"), { description: t("장면 구성에서 캐릭터를 배정해주세요.") });
  }, [pose.figures, notePoseEdit, t]);

  const applySinglePreset = useCallback((next: UltimateRigPose, id: string) => {
    if (!selectedFigureId) return;
    track("pose_preset_applied", { preset_id: id, preset_type: "single" });
    notePoseEdit();
    // A new pose lets go of the old one's pinned hands and feet.
    setPins((current) => withoutPins(current, [selectedFigureId]));
    updateFigure(selectedFigureId, (figure) => figure.ultimateRigPose ? { ...figure, ultimateRigPose: next } : figure);
  }, [selectedFigureId, notePoseEdit, updateFigure]);

  // 포즈 복사: editor state only, never saved with the scene.
  const [poseClipboard, setPoseClipboard] = useState<UltimateRigPose | null>(null);
  // 세부조정 › 마네킹: the body map picks the same joint the canvas does.
  const selectJoint = useCallback((bone: string | null) => {
    if (!selectedFigureId) return;
    setSelection({ figureId: selectedFigureId, bone });
  }, [selectedFigureId]);

  // 손·발 고정: the lock on the body map or the joint card's button. Pins act in IK only.
  const togglePin = useCallback((effector: UltimateEffector) => {
    if (!selectedFigureId) return;
    if (!ikDragging) { toast.info(t("고정은 손발 끌기를 켜야 작동해요"), { description: t("캔버스 아래에서 켤 수 있어요.") }); return; }
    const figurePins = pins[selectedFigureId] ?? {};
    const name = LIMB_LABEL[effector];
    if (figurePins[effector]) {
      const { [effector]: _released, ...rest } = figurePins;
      void _released;
      setPins((current) => ({ ...current, [selectedFigureId]: rest }));
      toast.success(t("{0} 고정을 풀었어요", name));
      return;
    }
    const pin = overlayLink.capturePin(effector);
    if (!pin) return;
    setPins((current) => ({ ...current, [selectedFigureId]: { ...current[selectedFigureId], [effector]: pin } }));
    toast.success(t("{0}{1} 이 위치에 고정했어요", name, hasFinalConsonant(name) ? t("을") : t("를")));
  }, [selectedFigureId, ikDragging, pins, overlayLink, t]);
  const changePins = useCallback((figureId: string, next: FigurePins) => setPins((current) => ({ ...current, [figureId]: next })), []);

  // Joint card, hand shapes and pose tools hand back a whole new pose for the selected figure.
  const changeSelectedRigPose = useCallback((next: UltimateRigPose | ((current: UltimateRigPose) => UltimateRigPose), message?: string) => {
    if (!selectedFigureId) return;
    notePoseEdit();
    updateFigure(selectedFigureId, (figure) => figure.ultimateRigPose ? { ...figure, ultimateRigPose: typeof next === "function" ? next(figure.ultimateRigPose) : next } : figure);
    if (message) toast.success(message);
  }, [selectedFigureId, notePoseEdit, updateFigure]);

  const applyDuoCard = useCallback((id: string) => {
    if (pose.figures.slice(0, 2).some((figure) => !figure.ultimateRigPose)) {
      toast.info(t("2인 자세는 새 모델 인물에만 적용할 수 있어요."));
      return;
    }
    applyUltimateDuoPreset(id);
  }, [pose.figures, applyUltimateDuoPreset, t]);

  // ★내 자세: apply a saved entry by the scope it was saved with.
  const applySavedScene = useCallback((entry: SavedScene) => {
    if (entry.scope === "camera") {
      cameraQueue.restore(entry.camera);
      return;
    }
    notePoseEdit();
    if (entry.scope === "figure") {
      const target = pose.figures.find((figure) => figure.id === selectedFigureId);
      if (!target?.ultimateRigPose) { toast.info(t("자세를 적용할 새 모델 인물을 선택해 주세요.")); return; }
      setPins((current) => withoutPins(current, [target.id]));
      updateFigure(target.id, (figure) => ({ ...figure, ultimateRigPose: structuredClone(entry.pose), position: [figure.position[0], entry.height, figure.position[2]] }));
      return;
    }
    const known = new Set((characters ?? []).map((character) => character.id));
    const figures = entry.figures.map((figure) => ({ ...structuredClone(figure), id: nanoid(8), characterId: figure.characterId && known.has(figure.characterId) ? figure.characterId : null }));
    setPose((current) => ({ ...current, ...(entry.settings ? { ...entry.settings, drawingStyleId: undefined } : {}), figures }));
    setSelection({ figureId: figures[0].id, bone: null });
    // Scene saves made before QA-03 have no camera and keep the current view.
    const camera = savedSceneCamera(entry);
    if (camera) cameraQueue.restore(camera);
  }, [cameraQueue, characters, notePoseEdit, pose.figures, selectedFigureId, t, updateFigure]);

  // Applies a public saved pose opened from the home feed, once loaded (state declared above).
  useEffect(() => {
    if (!linkedSaved) return;
    const entry = linkedSaved;
    queueMicrotask(() => { setLinkedSaved(null); applySavedScene(entry); });
  }, [linkedSaved, applySavedScene]);

  const closeSaveDialog = useCallback(() => setSaveDialog(null), []);
  const nextSaveName = () => t("내 자세 {0}", savedPoses.items.length + 1);
  const captureThumb = useCallback(async () => thumbnailFromCapture(captureRef.current(pose.figures)?.dataUrl ?? ""), [pose.figures]);

  async function saveScene({ name, scope, tags, include, ...extras }: SaveSceneRequest): Promise<string | null> {
    let input: SavedSceneInput;
    if (scope === "camera") {
      const camera = cameraAccess.current?.read();
      if (!camera) return t("카메라 정보를 읽지 못했어요. 잠시 후 다시 시도해 주세요.");
      input = { name, tags, scope, camera };
    } else if (scope === "figure") {
      if (!selectedFigure?.ultimateRigPose) return t("저장할 새 모델 인물을 선택해 주세요.");
      input = { name, tags, scope, pose: selectedFigure.ultimateRigPose, height: selectedFigure.position[1] };
    } else {
      // The live view, so opening the scene shows the framing it was saved with.
      const camera = cameraAccess.current?.read() ?? undefined;
      input = {
        name, tags, scope, camera,
        figures: pose.figures.map((figure) => ({ ...figure, characterId: include.characters ? figure.characterId : null })),
        settings: include.settings ? { aspect: pose.aspect, light2d: pose.light2d, renderMode: pose.renderMode, style: pose.style, background: pose.background, distortion: pose.distortion } : undefined,
      };
    }
    const failure = await savedPoses.save(input, extras);
    if (failure) return failure;
    setSaveDialog(null);
    toast.success(extras.visibility && extras.visibility !== "private" && savedPoses.inAccount
      ? t("저장하고 홈 피드에 공개했어요. ★내 자세에서도 다시 불러올 수 있어요.")
      : t("저장했어요. 자세 탭의 ★내 자세에서 다시 불러올 수 있어요."));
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
        setCharacters((await queryClient.fetchQuery(charactersQuery)).filter((c) => !c.pending));
      }
      updateFigure(target, (figure) => ({ ...figure, characterId: created.id }));
      toast.success(t("{0}{1} 내 캐릭터에 추가하고 배정했어요.", t(example.name), hasFinalConsonant(example.name) ? t("을") : t("를")));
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
  }, [setPickedFigureId]);

  // 관절 모드를 벗어나면 관절 선택을 풀어 피규어 기즈모로 전환한다.
  const changeEditMode = useCallback((next: EditMode) => {
    setEditMode(next);
    if (next !== "bone") setSelection((s) => (s ? { ...s, bone: null } : s));
  }, []);

  const convertSelectedFigure = useCallback(() => {
    if (!selectedFigure || selectedFigure.ultimateRigPose) return;
    updateFigure(selectedFigure.id, (figure) => ({ ...figure, ultimateRigPose: createUltimateRigPose() }));
    setSelection({ figureId: selectedFigure.id, bone: null });
    toast.info(t("새 모델로 전환했습니다. 기존 모델의 포즈 데이터는 보존됩니다."));
  }, [selectedFigure, t, updateFigure]);

  const registerCapture = useCallback((fn: CaptureScene) => {
    captureRef.current = fn;
  }, []);

  const rawCapture = useCallback(
    () => captureRef.current(pose.figures)?.dataUrl ?? "",
    [pose.figures],
  );

  const characterById = useMemo(
    () => new Map((characters ?? []).map((c) => [c.id, c])),
    [characters],
  );

  // Head badges: "피규어 1 · 카일" or "미배정".
  const figureLabels = useMemo(() => Object.fromEntries(pose.figures.map((figure, index) => [figure.id,
    t("피규어 {0} · {1}", index + 1, figure.characterId ? (characterById.get(figure.characterId)?.name ?? t("미배정")) : t("미배정"))])), [pose.figures, t, characterById]);

  // Capture raw canvas → apply lens distortion → final dataURL + 화면 배치.
  async function captureFinal(): Promise<CaptureResult> {
    const raw = captureRef.current(pose.figures);
    if (!raw?.dataUrl) throw new FriendlyError(CAPTURE_NOT_READY);
    return {
      dataUrl: await applyDistortion(
        raw.dataUrl,
        pose.distortion.type,
        pose.distortion.strength,
      ),
      layout: raw.layout,
      // Read in the capture's tick, before the distortion await.
      camera: raw.camera,
    };
  }

  // 생성은 비동기 — enqueue까지만 여기서 하고, 이후 상태는 GenerationProvider가
  // 페이지 밖에서도 계속 따라간다. (SDD §4-D3)
  function showResult(result: GenerationResult) {
    setResultUrl(result.resultUrl);
    const aspectAtRequest = requestedAspectRef.current ?? pose.aspect;
    setResultAspect(aspectAtRequest);
    shownPoseRef.current = pose;
    setResultShown(aspectAtRequest === pose.aspect);
    setResultGenerationId(result.generationId);
    setRetryRootId(result.retryRootId);
    setRetryRemaining(result.retryRemaining);
  }

  /** `confirmed`: the user has just agreed to spend a generation (the resume window). */
  async function generate({ confirmed = false } = {}) {
    if (busy) return;
    if (authed === null) {
      toast.info(t("로그인 상태를 확인하고 있어요. 잠시 후 다시 시도해 주세요."));
      return;
    }
    if (!authed) {
      // 로그인 이동 전 편집 중인 장면을 동기적으로 저장한다. 돌아오면 이어서 생성할지 묻는다.
      savePose(pose);
      savePendingGeneration({ provider: GENERATION_PROVIDER, extraPrompt, pose, source: sourceRef.current });
      toast.info(t("AI 생성은 로그인 후 이용할 수 있어요"), {
        description: t("로그인 후 이 브라우저에서 작업을 이어서 진행할 수 있어요."),
      });
      router.push("/login?next=/workshop");
      return;
    }
    // 장면의 모든 피규어에 캐릭터가 배정돼 있어야 한다 — 서버도 같은 규칙으로
    // 400을 돌려주지만, 여기서 먼저 걸러 캡처/업로드를 낭비하지 않는다.
    if (pose.figures.some((f) => !f.characterId)) {
      toast.error(FRIENDLY.characterUnassigned);
      return;
    }
    // One request per press: another press while this one is still capturing
    // or asking (before `requesting`) is ignored.
    if (startingRef.current) return;
    startingRef.current = true;
    try {
      await requestGeneration(confirmed);
    } finally {
      startingRef.current = false;
    }
  }

  // The member already agreed to spend one in the window. The mannequins must be on screen first: the
  // request carries a picture of them.
  const generateRef = useRef(generate);
  useEffect(() => { generateRef.current = generate; });
  useEffect(() => {
    if (!quickMaking || authed === null || !characters || !quickRef.current) return;
    let tries = 0;
    const timer = setInterval(() => {
      const ready = !!cameraAccess.current && !!captureRef.current(pose.figures)?.dataUrl;
      if (!ready && ++tries < 100) return;
      clearInterval(timer);
      setQuickMaking(false);
      if (!quickRef.current) return;
      quickRef.current = null;
      if (!ready) { toast.error(FRIENDLY.quickNotReady); return; }
      if (busyRef.current) { toast.info(FRIENDLY.quickBusy); return; }
      void generateRef.current({ confirmed: true });
    }, 200);
    return () => clearInterval(timer);
  }, [quickMaking, authed, characters, pose.figures]);

  async function requestGeneration(confirmed: boolean) {
    let capture: CaptureResult;
    try {
      capture = await captureFinal();
    } catch (e) {
      track("generation_request_failed", { kind: "pose", stage: "capture_or_network" });
      const msg = friendlyMessage(e, FRIENDLY.busy);
      setGenError(msg);
      setRequestFailure(msg);
      return;
    }
    const { dataUrl, layout, camera } = capture;
    // Asked before anything is sent: cancelling leaves no request, no charge
    // and the last result on screen. A waist-down crop (head and chest in the
    // frame) is deliberate and not mentioned.
    const outside = figuresOutOfFrame(layout);
    if ((!confirmed || outside.length) && !(await confirm(generationConfirm(outside, layout.length)))) return;
    setRequesting(true);
    setRequestFailure(null);
    track("generation_requested", { kind: "pose", provider: GENERATION_PROVIDER, figure_count: pose.figures.length, aspect: pose.aspect, render_mode: pose.renderMode });
    setResultUrl(null);
    setResultShown(false);
    requestedAspectRef.current = pose.aspect;
    setResultGenerationId(null);
    setRetryRootId(null);
    setRetryRemaining(null);
    holdRetryKey(null);
    setGenError(null);
    const source = sourceRef.current;
    try {
      const { r, json } = await withTimeout(REQUEST_TIMEOUT_MS, FRIENDLY.requestTimedOut, async (signal) => {
        const r = await fetch("/api/generate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            provider: GENERATION_PROVIDER,
            poseRenderDataUrl: dataUrl,
            // The camera the PNG was rendered from, not the stale pose.camera.
            pose: { ...generationPose(pose, camera), drawingStyleId: ownStyleId },
            // 마네킹↔캐릭터를 잇는 근거. 서버가 이걸로 프롬프트의 위치 서술을 만든다.
            layout,
            extraPrompt,
            ...(source ? { source: { kind: source.kind, id: source.id, mode: source.mode, characterChanged: true, edited: source.scene !== null && source.scene !== posesOf(pose) } } : {}),
          }),
          signal,
        });
        return { r, json: await r.json() };
      });
      window.dispatchEvent(new Event("clicktoon:hourly-usage"));
      if (!r.ok) {
        track("generation_request_failed", { kind: "pose", stage: "http", status: r.status });
        if (json.code === "QUOTA_EXCEEDED") {
          toast.error(FRIENDLY.quotaTitle, {
            description: FRIENDLY.quotaPose,
            duration: 10000,
            action: {
              label: t("요금제 보기"),
              onClick: () => router.push("/pricing"),
            },
          });
        } else if (json.code === "DRAWING_STYLE_NOT_FOUND") {
          setPose((current) => ({ ...current, drawingStyleId: undefined }));
          void queryClient.invalidateQueries({ queryKey: queryKeys.drawingStyles });
          toast.error(FRIENDLY.drawingStyleNotFound, { duration: 8000 });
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
      holdRetryKey(idempotencyKey);
      const { r, json } = await withTimeout(REQUEST_TIMEOUT_MS, FRIENDLY.requestTimedOut, async (signal) => {
        const r = await fetch(`/api/generations/${resultGenerationId}/retry`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ idempotencyKey }),
          signal,
        });
        return { r, json: await r.json() };
      });
      if (!r.ok) {
        // Only a definite client rejection establishes that no job was queued.
        if (r.status >= 400 && r.status < 500) holdRetryKey(null);
        throw new FriendlyError(friendlyResponseError("generation", r.status, json.code));
      }
      holdRetryKey(null);
      generation.start(json.generationId);
    } catch (e) {
      setRequestFailure(friendlyMessage(e, FRIENDLY.busy));
      // A request can fail after consuming an attempt.
      try {
        const r = await fetch(`/api/generations/${retryRootId}`, { signal: AbortSignal.timeout(10_000) });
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
    } catch (error) {
      toast.error(friendlyMessage(error, FRIENDLY.captureFailed));
    }
  }

  return (
    <main
      className={`grid grid-cols-1 gap-4 p-4 lg:h-[calc(100dvh-4rem)] lg:grid-rows-[minmax(0,1fr)] ${panelCollapsed ? "lg:grid-cols-[minmax(0,1fr)_52px]" : panelWidth ? "lg:grid-cols-[minmax(0,1fr)_min(var(--panel-width),calc(100%-31rem))]" : "lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[minmax(0,1fr)_360px]"}`}
      style={panelWidth ? { "--panel-width": `${panelWidth}px` } as CSSProperties : undefined}
    >
      {/* Center — 포즈 에디터. 결과는 출력 영역 위에 겹쳐 보이고 눈 아이콘으로 켜고 끈다. */}
      <WorkshopCanvas
        pose={pose}
        selection={selection}
        figureMode={editMode === "rotate" ? "rotate" : "translate"}
        boneEditing={!!selectedFigure?.ultimateRigPose || editMode === "bone"}
        onSelect={setSelection}
        onRotateBone={onRotateBone}
        onTransformFigure={onTransformFigure}
        registerCapture={registerCapture}
        registerCamera={registerCamera}
        figureLabels={figureLabels}
        pickedFigureId={pickedFigureId}
        onPickFigure={setPickedFigureId}
        showPoints={showPoints}
        showFingerPoints={showFingerPoints}
        ikDragging={ikDragging}
        limitJoints={limitJoints}
        onShowPointsChange={setShowPoints}
        onShowFingerPointsChange={setShowFingerPoints}
        onIkDraggingChange={setIkDragging}
        onLimitJointsChange={changeLimitJoints}
        gizmo={gizmo}
        onGizmoChange={setGizmo}
        pins={pins}
        onPinsChange={changePins}
        link={overlayLink}
        onGesture={history.hold}
        history={history}
        onPhotoRequest={(file) => setPhotoRequest({ id: crypto.randomUUID(), ...(file ? { file } : {}) })}
        result={{
          url: resultUrl,
          matchesAspect: resultMatchesAspect,
          visible: resultVisible,
          onToggle: toggleResult,
          onHide: () => setResultShown(false),
          toolbar: (
            <ResultToolbar
              retryRemaining={retryRemaining}
              retrying={busy}
              canRetry={!!retryRootId && (retryKeyHeld || (retryRemaining !== null && retryRemaining > 0))}
              onRetry={() => void retryQuality()}
              onDownload={() => { if (resultUrl) void downloadAsPng(resultUrl, resultFileName()); }}
              galleryHref={resultGenerationId ? `/gallery?g=${resultGenerationId}` : "/gallery"}
              generationId={resultGenerationId}
            />
          ),
          rating: resultGenerationId && !demo ? <ResultRatingPopup key={resultGenerationId} id={resultGenerationId} /> : null,
        }}
      />

      {/* Sidebar */}
      <div className="relative h-full min-h-0 min-w-0">
      {!panelCollapsed && <PanelResizer width={panelWidth} onChange={changePanelWidth} />}
      <aside className="relative flex h-full min-h-0 flex-col overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--background)] [&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-offset-2 [&_button:focus-visible]:outline-[var(--accent)] [&_select:focus-visible]:outline-2 [&_select:focus-visible]:outline-offset-2 [&_select:focus-visible]:outline-[var(--accent)]">
        {panelCollapsed && <div className="hidden h-full flex-col items-center gap-3 py-3 lg:flex">
          <Button variant="secondary" size="icon" ref={expandButton} type="button" aria-label={t("포즈 작업실 펼치기")} aria-expanded={false} title={t("포즈 작업실 펼치기")} onClick={() => togglePanel(false)}
            >
            <ChevronLeft size={18} aria-hidden="true" />
          </Button>
          <Button variant="plain" type="button" onClick={() => togglePanel(false)} tabIndex={-1} aria-hidden="true"
            className="text-sm font-semibold tracking-tight text-[var(--muted)] [writing-mode:vertical-rl] hover:text-[var(--foreground)]">{t("포즈 작업실")}</Button>
        </div>}
        <div className={panelCollapsed ? "contents lg:hidden" : "contents"}>
        <div className="shrink-0 space-y-3 border-b border-[var(--border)] px-4 pb-3 pt-4">
          <div className="flex items-center justify-between gap-2">
            <h1 className="text-lg font-semibold tracking-tight">{t("포즈 작업실")}</h1>
            <Button variant="secondary" size="icon" ref={collapseButton} type="button" aria-label={t("포즈 작업실 접기")} aria-expanded={true} title={t("접어서 화면 넓게 보기")} onClick={() => togglePanel(true)}
              className="hidden lg:inline-flex">
              <ChevronRight size={18} aria-hidden="true" />
            </Button>
          </div>
          <div role="tablist" aria-label={t("작업실 메뉴")} className="grid grid-cols-3 gap-1 rounded-lg bg-[var(--surface-2)] p-1">
            {WORKSHOP_TABS.map(({ id, label }) => (
              <ChoiceButton look="tab" selected={tab === id} key={id} type="button" role="tab" id={`workshop-tab-${id}`} aria-selected={tab === id} aria-controls={`workshop-panel-${id}`} onClick={() => setTab(id)}
                >
                {t(label)}
              </ChoiceButton>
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
            <Button variant="secondary" type="button" className="mb-4 w-full" onClick={() => setSaveDialog("scene")}>
              <Save /> {t("지금 자세 저장")} <kbd className="ml-1 rounded border border-[var(--border)] bg-[var(--background)] px-2 text-[10px] font-normal text-[var(--muted)]">Ctrl+S</kbd>
            </Button>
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
            <Button variant="secondary" type="button" className="mt-4 w-full" onClick={downloadCapture}><Camera /> {t("캔버스 캡처")}</Button>
          </section>
          <section role="tabpanel" id="workshop-panel-adjust" aria-labelledby="workshop-tab-adjust" hidden={tab !== "adjust"}>
            <AdjustTab
              pose={pose}
              selectedFigure={selectedFigure}
              figureLabels={figureLabels}
              onSelectFigure={selectFigure}
              onTransformFigure={onTransformFigure}
              onScaleChange={setFigureScale}
              onHeightChange={setFigureHeight}
              onResetPlacement={resetPlacement}
              editMode={editMode}
              onEditModeChange={changeEditMode}
              onConvertFigure={convertSelectedFigure}
              onSceneChange={(patch) => setPose((p) => ({ ...p, ...patch }))}
              capture={rawCapture}
              mannequin={{
                joint: selection?.bone ?? null,
                onSelectJoint: selectJoint,
                limitJoints,
                ikDragging,
                onChange: changeSelectedRigPose,
                clipboard: poseClipboard,
                onCopy: (copied) => { setPoseClipboard(copied); toast.success(t("포즈를 복사했어요"), { description: t("다른 인물을 골라 붙여넣을 수 있어요.") }); },
                gizmo,
                link: overlayLink,
                pins: selectedFigureId ? pins[selectedFigureId] : undefined,
                onTogglePin: togglePin,
                onGesture: history.hold,
              }}
              debug={process.env.NODE_ENV === "development" && searchParams.get("poseDebug") === "1" && (
                <PoseDebugPanel
                  pose={pose}
                  disabled={busy}
                  onApply={(figures) => {
                    setPose((current) => ({ ...current, figures }));
                    setSelection({ figureId: figures[0].id, bone: null });
                  }}
                />
              )}
            />
          </section>
        </div>

        {/* Fixed bottom: generation settings drawer + "이 자세로 그림 만들기" (11-26 plan B). */}
        <GenerationDrawer
          style={currentStyle}
          ownStyles={ownStyles}
          onStyleChange={(style, own) => setPose((p) => ({ ...p, style, drawingStyleId: own ?? undefined, renderMode: renderModeForStyle(style) }))}
          background={pose.background ?? "auto"}
          onBackgroundChange={(background) => setPose((p) => ({ ...p, background }))}
          onReset={() => { setPose((p) => ({ ...p, style: DEFAULT_STYLE, drawingStyleId: undefined, renderMode: "color", background: "auto" })); setExtraPrompt(""); }}
          extraPrompt={extraPrompt}
          onExtraPromptChange={setExtraPrompt}
          busy={busy}
          genStatus={genStatus}
          genError={genError}
          usage={<>
            {authed && !demo && <HourlyUsage kind="generation" />}
            {(demo || authed === false || (!quotaUnlimited && quotaLeft !== null)) && (
              <p>{demo ? t("시연 모드 — 크레딧 차감 없음") : authed === false ? t("가입하면 무료 {0}회 · 쓴 만큼 {1}시간 뒤 다시 채워져요", policy.freeGenerations, policy.freeReturnHours) : quota && (quota.plan.kind === "free" || quota.paid === 0) ? t("무료 생성 {0}회 남음 · 쓴 만큼 {1}시간 뒤 다시 채워져요", quota.free, returnHours(quota)) : t("남은 생성 {0}회 · 1회 {1}크레딧", quotaLeft, quota?.cost ?? 20)}</p>
            )}
          </>}
          extra={authed && !demo && !quotaUnlimited && quotaLeft === 0 ? (
            <ButtonLink href="/pricing" variant="secondary" className="w-full"><CreditCard /> {t("이용권 보기")}</ButtonLink>
          ) : null}
          onGenerate={() => void generate()}
          onRetry={() => { track("generation_retry_requested", { kind: "pose" }); void generate(); }}
        />
        </div>
      </aside>
      </div>
      {(requesting || requestFailure || (generation.active && !generation.active.hidden)) && (
        <BusyOverlay
          title={t("이미지를 만들고 있어요")}
          detail={generation.phase === "processing" ? t("AI가 그림을 그리고 있어요") : generating ? t("순서를 기다리고 있어요") : t("장면을 준비하고 있어요")}
          expected={t("보통 1~2분")}
          finish={requesting ? null : requestFailure ? {
            tone: "failed",
            title: t("이미지를 만들지 못했어요"),
            message: requestFailure,
            action: <Button type="button" variant="secondary" onClick={() => setRequestFailure(null)}>{t("확인")}</Button>,
          } : generation.phase === "done" && generation.result ? {
            tone: "done",
            title: t("이미지가 완성됐어요!"),
            action: <Button type="button" onClick={() => { showResult(generation.result!); generation.dismiss(); }}>{t("결과 보러 가기")}</Button>,
          } : generation.phase === "failed" ? {
            tone: "failed",
            title: t("이미지를 만들지 못했어요"),
            message: generation.failure ?? undefined,
            action: <Button type="button" variant="secondary" onClick={generation.dismiss}>{t("확인")}</Button>,
          } : generation.stillRunning ? {
            tone: "done",
            title: t("아직 만들고 있어요"),
            message: t("평소보다 오래 걸리고 있어요. 장면으로 돌아가 있어도 완성되면 알려 드릴게요."),
            action: <Button type="button" variant="secondary" onClick={generation.hide}>{t("장면으로 돌아가기")}</Button>,
          } : null}
        />
      )}
      {saveDialog && <SaveSceneDialog initialScope={saveDialog} canSaveFigure={!!selectedFigure?.ultimateRigPose} defaultName={nextSaveName()}
        inAccount={savedPoses.inAccount} collections={savedPoses.collections} results={myResults} captureThumb={captureThumb} onSave={saveScene} onClose={closeSaveDialog} />}
      <ResumeGenerationDialog
        open={resumeOffer}
        usage={demo ? t("시연 모드라 크레딧이 차감되지 않아요.") : quotaUnlimited ? null : quota && (quota.plan.kind === "free" || quota.paid === 0) ? t("무료 생성 1회가 쓰여요 · 지금 {0}회 남음", quota.free) : quota ? t("1회 {0}크레딧이 쓰여요 · 남은 생성 {1}회", quota.cost, quotaLeft) : t("생성하면 이용 횟수 1회가 쓰여요.")}
        onConfirm={() => { setResumeOffer(false); void generate({ confirmed: true }); }}
        onClose={() => setResumeOffer(false)}
      />
      {confirmDialog}
      <PhotoPoseFlow authenticated={authed} userId={userId} characters={characters ?? []} currentCharacterIds={pose.figures.map((figure) => figure.characterId)} request={photoRequest} suppressIntro={arrivedWithComposition} onApply={applyPhotoPose} onEntryClear={setEntryClear} />
      <FirstVisitGuide ready={entryClear && !busy && !resultVisible && !saveDialog && !resumeOffer} />
    </main>
  );
}
