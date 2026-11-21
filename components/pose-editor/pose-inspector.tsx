"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { Grid, OrbitControls } from "@react-three/drei";
import { createUltimateRigPose, parseUltimateRigPose, ULTIMATE_JOINTS, type UltimateJointId, type UltimateRigPose } from "@/lib/pose/ultimate-rig";
import { ULTIMATE_PRESET_GROUPS, ULTIMATE_RIG_PRESETS, ultimatePoseForPreset, type UltimateRigPreset } from "@/lib/pose/ultimate-rig-presets";
import { ULTIMATE_JOINT_LIMITS } from "@/lib/pose/ultimate-rig-limits";
import { solveUltimateLimbIk, type UltimateEffector } from "@/lib/pose/ultimate-rig-ik";
import { UltimateRigFigure } from "./ultimate-rig-studio";
import { REFERENCE_POSE_EXAMPLES } from "@/lib/pose/reference-pose-examples";
import { describeUltimatePose, solveSemanticPose, type SemanticPose, type SemanticSolveResult } from "@/lib/pose/ultimate-rig-semantic-pose";

const jointIds = Object.keys(ULTIMATE_JOINTS) as UltimateJointId[];
type Vec3 = [number, number, number];
type Parsed = { kind: string; pose: UltimateRigPose; rejected: SemanticSolveResult["rejected"] };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** Data-map answers arrive either as records or as the model's arrays of {id, direction|degrees}. */
function toSemantic(value: Record<string, unknown>): SemanticPose {
  const table = (input: unknown, field: "direction" | "degrees") => {
    if (Array.isArray(input)) return Object.fromEntries(input.filter(isRecord).map((item) => [String(item.id), item[field] as Vec3]));
    return isRecord(input) ? (input as Record<string, Vec3>) : {};
  };
  return { limbs: table(value.limbs, "direction"), angles: table(value.angles, "degrees") };
}

/**
 * Accepts, in this order: an API response ({people: [{pose}]}, person 1), a rig pose, a server log
 * record ({estimate}), a data-map pose ({limbs, angles}) or a bare joint map
 * in radians. Data-map input is solved exactly as the API route solves it.
 */
function parseInput(text: string, base: UltimateRigPose): Parsed {
  let value: unknown = JSON.parse(text);
  if (!isRecord(value)) throw new Error("JSON 객체가 필요합니다.");
  // Responses and log records list people; the inspector shows person 1.
  if (Array.isArray(value.people) && isRecord(value.people[0])) value = value.people[0];
  else if (isRecord(value.estimate) && Array.isArray(value.estimate.people) && isRecord(value.estimate.people[0])) value = { estimate: value.estimate.people[0] };
  if (!isRecord(value)) throw new Error("JSON 객체가 필요합니다.");
  if (isRecord(value.pose)) return { kind: "API 응답의 pose (라디안)", pose: parseUltimateRigPose(value.pose), rejected: [] };
  if ("rigVersion" in value) return { kind: "리그 포즈 (라디안)", pose: parseUltimateRigPose(value), rejected: [] };
  const semanticSource = isRecord(value.estimate) ? value.estimate : "limbs" in value || "angles" in value ? value : null;
  if (semanticSource) {
    const solved = solveSemanticPose(toSemantic(semanticSource), base);
    return { kind: isRecord(value.estimate) ? "서버 로그의 estimate (데이터맵 형식, 신뢰도 무시)" : "데이터맵 형식 (방향 + 의미 각도)", pose: solved.pose, rejected: solved.rejected };
  }
  const joints = isRecord(value.joints) ? value.joints : value;
  return { kind: "관절 각도 맵 (라디안)", pose: parseUltimateRigPose({ ...createUltimateRigPose(), joints }), rejected: [] };
}

const THROTTLE_MS = 300;
const serialize = (pose: UltimateRigPose, mode: "datamap" | "raw") => JSON.stringify(mode === "datamap" ? describeUltimatePose(pose) : pose, null, 1);

export function PoseInspector() {
  const [pose, setPose] = useState<UltimateRigPose>(createUltimateRigPose);
  const [text, setText] = useState("");
  const [status, setStatus] = useState("프리셋을 고르거나 JSON을 붙여 넣고 적용을 눌러 주세요.");
  const [mode, setMode] = useState<"datamap" | "raw">("datamap");
  const [merge, setMerge] = useState(false);
  const [active, setActive] = useState<string | null>(null);
  const [joint, setJoint] = useState<UltimateJointId>("elbow_l");
  const [locked, setLocked] = useState<UltimateJointId | null>(null);
  const [dragging, setDragging] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const rotation = pose.joints[joint] ?? [0, 0, 0];

  // Manual edits reach the JSON box at most once per THROTTLE_MS, always with the latest pose.
  const latest = useRef({ pose, mode });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => { latest.current = { pose, mode }; }, [pose, mode]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  function edit(update: (joints: UltimateRigPose["joints"]) => UltimateRigPose["joints"]) {
    setPose((current) => ({ ...current, joints: update(current.joints) }));
    setActive(null);
    if (timer.current) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      setText(serialize(latest.current.pose, latest.current.mode));
      setStatus(`직접 조작한 포즈를 JSON에 반영했습니다 · 관절 ${Object.keys(latest.current.pose.joints).length}개`);
    }, THROTTLE_MS);
  }
  function setAxis(axis: number, degrees: number) {
    edit((joints) => {
      const next: Vec3 = [...(joints[joint] ?? [0, 0, 0])];
      next[axis] = degrees * Math.PI / 180;
      return { ...joints, [joint]: next };
    });
  }

  function apply(source: string, label?: string) {
    try {
      const parsed = parseInput(source, merge ? pose : createUltimateRigPose());
      setPose(parsed.pose);
      const rejected = parsed.rejected.map((entry) => `${entry.id}(${entry.reason}${entry.errorDegrees ? ` ${entry.errorDegrees.toFixed(0)}°` : ""})`).join(", ");
      setStatus(`${label ? `${label} · ` : ""}형식: ${parsed.kind} · 적용된 관절 ${Object.keys(parsed.pose.joints).length}개${rejected ? ` · 변환 실패: ${rejected}` : ""}`);
    } catch (error) {
      setStatus(`적용하지 못했습니다: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  function showPreset(preset: UltimateRigPreset, view = mode) {
    const source = serialize(ultimatePoseForPreset(preset), view);
    setActive(preset.id);
    setText(source);
    apply(source, `${preset.label} (${preset.id})`);
  }

  return (
    <main className="mx-auto min-h-screen max-w-7xl bg-[#fcfaf7] p-6 text-[#403a43]">
      <h1 className="text-2xl font-semibold">포즈 검사 도구</h1>
      <p className="mt-2 text-sm text-[var(--muted)]">개발 전용입니다. 프리셋이나 AI 응답 JSON을 리그에 적용해 눈으로 확인하고, 관절을 직접 움직이면 0.3초 간격으로 JSON에 반영됩니다. 저장 데이터는 변경되지 않습니다.</p>
      <div className="mt-5 grid gap-4 lg:grid-cols-[220px_1fr_380px]">
        <section className="max-h-[78vh] space-y-3 overflow-y-auto rounded-2xl border border-[var(--border)] bg-white p-4 text-sm">
          <label className="block text-xs">JSON 표시 형식
            <select className="mt-1 w-full rounded-lg border border-[var(--border)] p-2" value={mode} onChange={(event) => {
              const next = event.target.value as "datamap" | "raw";
              setMode(next);
              const preset = ULTIMATE_RIG_PRESETS.find((item) => item.id === active);
              if (preset) showPreset(preset, next);
              else if (text) setText(serialize(pose, next));
            }}>
              <option value="datamap">데이터맵 형식 (AI에게 주는 값)</option>
              <option value="raw">리그 각도 (라디안, 손실 없음)</option>
            </select>
          </label>
          <div>
            <h2 className="mb-1 text-xs font-semibold text-[var(--muted)]">AI 프롬프트 예시 (실제 전송 값)</h2>
            <div className="flex flex-wrap gap-1">
              {REFERENCE_POSE_EXAMPLES.map((example) => (
                <button key={example.id} type="button" title={example.meaning ?? example.id} onClick={() => {
                  const source = JSON.stringify(example.pose, null, 1);
                  setActive(`example:${example.id}`);
                  setText(source);
                  apply(source, `AI 예시 ${example.id}${example.meaning ? ` — ${example.meaning}` : ""}`);
                }} className={`rounded-md border px-2 py-1 text-xs ${active === `example:${example.id}` ? "border-[var(--accent)] bg-[var(--accent)] text-white" : "border-[var(--border)] bg-white"}`}>
                  {example.id}
                </button>
              ))}
            </div>
          </div>
          <p className="text-xs text-[var(--muted)]">아래는 편집기 프리셋입니다.</p>
          {ULTIMATE_PRESET_GROUPS.map((group) => (
            <div key={group}>
              <h2 className="mb-1 text-xs font-semibold text-[var(--muted)]">{group}</h2>
              <div className="flex flex-wrap gap-1">
                {ULTIMATE_RIG_PRESETS.filter((preset) => preset.group === group).map((preset) => (
                  <button key={preset.id} type="button" onClick={() => showPreset(preset)} className={`rounded-md border px-2 py-1 text-xs ${active === preset.id ? "border-[var(--accent)] bg-[var(--accent)] text-white" : "border-[var(--border)] bg-white"}`}>
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </section>
        <div className="relative h-[78vh] min-h-[420px] overflow-hidden rounded-2xl bg-[#eeeaf0]">
          <Canvas shadows camera={{ position: [1.6, 1.3, 3.6], fov: 42 }} onPointerMissed={() => setLocked(null)}>
            <color attach="background" args={["#eeeaf0"]} />
            <ambientLight intensity={1.2} />
            <directionalLight position={[3, 5, 4]} intensity={2} />
            <Grid args={[12, 12]} cellSize={0.25} sectionSize={1} fadeDistance={20} />
            <Suspense fallback={null}>
              <UltimateRigFigure
                pose={pose} index={0} x={0} figureScale={1} isDragging={dragging} showPoints={false} ikDragging limitJoints
                selectedJoint={locked} hasLockedJoint={!!locked}
                onSelect={(_, id) => { setJoint(id); setLocked(id); }}
                onHoverJoint={(_, id) => setLocked((current) => (current && current !== id ? null : current))}
                onRotate={(_, id, next) => edit((joints) => ({ ...joints, [id]: next }))}
                onDragging={setDragging}
                onTargetDrag={(scene, _, id, target) => {
                  const result = solveUltimateLimbIk(scene, id as UltimateEffector, target, 0.01, true);
                  edit((joints) => ({ ...joints, ...result.rotations }));
                  return result.reached;
                }}
                onHint={setHint}
              />
            </Suspense>
            <OrbitControls makeDefault enabled={!dragging} target={[0, 0.8, 0]} />
          </Canvas>
          {hint && !dragging && <div className="pointer-events-none absolute bottom-4 left-1/2 max-w-[90%] -translate-x-1/2 rounded-full bg-[#403748]/90 px-3 py-2 text-center text-xs text-white" role="status">{hint}</div>}
        </div>
        <section className="flex max-h-[78vh] flex-col gap-3 rounded-2xl border border-[var(--border)] bg-white p-4 text-sm">
          <div className="space-y-1 text-xs">
            <label className="block">관절 세부 조정
              <select className="mt-1 w-full rounded-lg border border-[var(--border)] p-2" value={joint} onChange={(event) => setJoint(event.target.value as UltimateJointId)}>
                {jointIds.map((id) => <option key={id} value={id}>{ULTIMATE_JOINTS[id].label} ({id})</option>)}
              </select>
            </label>
            {(["X", "Y", "Z"] as const).map((axis, index) => {
              const [min, max] = ULTIMATE_JOINT_LIMITS[joint][index];
              const degrees = Math.round(rotation[index] * 180 / Math.PI);
              return <label key={axis} className="flex items-center gap-2">
                <span className="w-16 shrink-0">{axis}: {degrees}°</span>
                <input className="block w-full" type="range" min={Math.min(min, degrees)} max={Math.max(max, degrees)} disabled={min === max} value={degrees} onChange={(event) => setAxis(index, Number(event.target.value))} />
              </label>;
            })}
          </div>
          <label className="flex min-h-0 flex-1 flex-col text-xs">JSON
            <textarea
              className="mt-1 min-h-[200px] flex-1 rounded-lg border border-[var(--border)] p-2 font-mono text-[11px] leading-snug"
              spellCheck={false}
              value={text}
              onChange={(event) => { setText(event.target.value); setActive(null); }}
              placeholder={'붙여 넣을 수 있는 형식\n1) API 응답: {"people": [{"pose": {...}}], "camera": ...} (1번 인물)\n2) 리그 포즈: {"rigVersion": "ultimate-bony/v1", "joints": {...}}\n3) 서버 로그 한 줄: {"estimate": {"limbs": [...], "angles": [...]}}\n4) 데이터맵 형식: {"limbs": {...}, "angles": {...}}\n5) 관절 각도 맵: {"elbow_l": [0, -1.2, 0]}'}
            />
          </label>
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={merge} onChange={(event) => setMerge(event.target.checked)} />
            현재 포즈 위에 병합 (끄면 T포즈에서 시작)
          </label>
          <div className="flex gap-2">
            <button type="button" className="flex-1 rounded-lg bg-[var(--accent)] px-4 py-2 text-white" onClick={() => apply(text)}>적용</button>
            <button type="button" className="rounded-lg border border-[var(--border)] px-4 py-2" onClick={() => { setPose(createUltimateRigPose()); setActive(null); setStatus("T포즈로 초기화했습니다."); }}>초기화</button>
          </div>
          <p role="status" className="text-xs leading-relaxed text-[var(--muted)]">{status}</p>
          <p className="text-[11px] leading-relaxed text-[var(--muted)]">데이터맵 형식의 방향은 인물 기준 [왼쪽, 위, 앞]입니다. 데이터맵 형식은 팔다리 비틀림과 손발 방향을 담지 못하므로, 조작한 값을 그대로 보존하려면 리그 각도 형식을 쓰세요.</p>
        </section>
      </div>
    </main>
  );
}
