"use client";

import { useT } from "@/lib/i18n/client";
import type { KeyboardEvent } from "react";
import type { UltimateJointId } from "@/lib/pose/ultimate-rig";
import type { UltimateEffector } from "@/lib/pose/ultimate-rig-ik";
import { LIMB_LABEL } from "@/lib/pose/ultimate-rig-pins";
import { controlJoint, jointDisplayName, type JointSide } from "@/lib/pose/ultimate-rig-controls-map";

type Point = readonly [number, number];

/**
 * Front view, so the character's right is on the screen's left (개발 전달 v1.1 §7).
 * Body map coordinates are in a 200 × 300 box, hand maps in 110 × 130.
 */
const BODY: Partial<Record<UltimateJointId, Point>> = {
  // The trunk joints in the model's order and spacing: head and two neck joints, then chest, three waist joints, hips.
  head: [100, 40], neck1: [100, 50], neck: [100, 60], chest: [100, 84],
  spine2: [100, 99.5], spine1: [100, 115], spine: [100, 130.5], root: [100, 146],
  clavicle_r: [87, 66], clavicle_l: [113, 66], shoulder_r: [70, 73], shoulder_l: [130, 73],
  elbow_r: [60, 113], elbow_l: [140, 113], wrist_r: [53, 152], wrist_l: [147, 152],
  hip_r: [86, 160], hip_l: [114, 160], knee_r: [84, 214], knee_l: [116, 214],
  ankle_r: [83, 266], ankle_l: [117, 266], toes_r: [79, 283], toes_l: [121, 283],
};

/** Left hand as drawn on the screen's right, palm toward the viewer; the right hand mirrors it. */
const DIGITS = [
  { base: "thumb", line: [[34, 100], [9, 60]], dots: [[26, 90], [18, 77], [12, 65]], width: [11, 6] },
  { base: "finger1", line: [[42, 64], [42, 18]], dots: [[42, 56], [42, 40], [42, 26]], width: [10, 6] },
  { base: "finger2", line: [[55, 62], [55, 12]], dots: [[55, 54], [55, 36], [55, 20]], width: [10, 6] },
  { base: "finger3", line: [[67, 64], [67, 20]], dots: [[67, 56], [67, 40], [67, 27]], width: [9, 5] },
  { base: "finger4", line: [[78, 68], [78, 34]], dots: [[78, 62], [78, 50], [78, 40]], width: [8, 5] },
] as const;

const SIDE_FILL: Record<JointSide, string> = { c: "var(--joint-center)", l: "var(--joint-left)", r: "var(--joint-right)" };
const SHAPE = "var(--border)";

/**
 * A limb segment that is widest at the joint that moves it and narrows toward the
 * next one: two end circles joined by their outer tangents (one filled shape).
 */
function Taper({ from, to, start, end }: { from: Point; to: Point; start: number; end: number }) {
  const [ax, ay] = from;
  const [bx, by] = to;
  const r1 = start / 2;
  const r2 = end / 2;
  const d = Math.hypot(bx - ax, by - ay);
  const theta = Math.atan2(by - ay, bx - ax);
  const phi = Math.acos(Math.max(-1, Math.min(1, (r1 - r2) / d)));
  const at = (x: number, y: number, r: number, angle: number) => `${(x + r * Math.cos(angle)).toFixed(2)},${(y + r * Math.sin(angle)).toFixed(2)}`;
  const points = [at(ax, ay, r1, theta + phi), at(bx, by, r2, theta + phi), at(bx, by, r2, theta - phi), at(ax, ay, r1, theta - phi)].join(" ");
  return <g fill={SHAPE}>
    <circle cx={ax} cy={ay} r={r1} />
    <circle cx={bx} cy={by} r={r2} />
    <polygon points={points} />
  </g>;
}

function Dot({ id, at, r, selected, onSelect }: { id: UltimateJointId; at: Point; r: number; selected: boolean; onSelect: (id: UltimateJointId | null) => void }) {
  const t = useT();
  const side = controlJoint(id)?.side ?? "c";
  const toggle = () => onSelect(selected ? null : id);
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    toggle();
  };
  return <g role="button" tabIndex={0} aria-label={t(jointDisplayName(id))} aria-pressed={selected} onClick={toggle} onKeyDown={onKeyDown}
    className="group cursor-pointer outline-none" data-joint={id}>
    <title>{t(jointDisplayName(id))}</title>
    {/* Selected: accent fill with a soft halo; the halo also marks keyboard focus. */}
    <circle cx={at[0]} cy={at[1]} r={r + 4} fill="var(--accent)" className={selected ? "opacity-30" : "opacity-0 group-focus-visible:opacity-40"} />
    <circle cx={at[0]} cy={at[1]} r={selected ? r + 1 : r} fill={selected ? "var(--accent)" : SIDE_FILL[side]} stroke="var(--surface)" strokeWidth={1.5} />
    {/* Larger invisible target for pointers. */}
    <circle cx={at[0]} cy={at[1]} r={Math.max(r + 4, 9)} fill="transparent" />
  </g>;
}

/** Lock buttons beside the wrists and ankles, outside the limb (screen left is the character's right). */
const LOCKS: Record<UltimateEffector, Point> = { wrist_r: [34, 150], wrist_l: [166, 150], ankle_r: [62, 262], ankle_l: [138, 262] };

/**
 * 자물쇠: pins that hand or foot where it is (IK only; in FK it rests, faded). Pressed = pinned.
 * Its own button so a press never selects the joint.
 */
function PinLock({ effector, pinned, active, onToggle }: { effector: UltimateEffector; pinned: boolean; active: boolean; onToggle: (effector: UltimateEffector) => void }) {
  const t = useT();
  const [x, y] = LOCKS[effector];
  const label = `${t(LIMB_LABEL[effector])} ${pinned ? t("고정 풀기") : t("이 위치에 고정")}${active ? "" : t(" (손발 끌기를 켜야 작동)")}`;
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    onToggle(effector);
  };
  return <g role="button" tabIndex={0} aria-label={t(label)} aria-pressed={pinned} data-pin-lock={effector} onClick={() => onToggle(effector)} onKeyDown={onKeyDown}
    className="group cursor-pointer outline-none" opacity={active ? 1 : 0.45}>
    <title>{t(label)}</title>
    <circle cx={x} cy={y} r={11} fill="var(--accent)" className="opacity-0 group-hover:opacity-15 group-focus-visible:opacity-40" />
    <rect x={x - 5} y={y - 1.5} width={10} height={8} rx={1.5} fill={pinned ? "var(--foreground)" : "var(--surface)"} stroke="var(--foreground)" strokeWidth={1.4} />
    <path d={pinned ? `M${x - 3} ${y - 1.5}v-2.5a3 3 0 0 1 6 0v2.5` : `M${x - 3} ${y - 1.5}v-2.5a3 3 0 0 1 6 0`} fill="none" stroke="var(--foreground)" strokeWidth={1.4} strokeLinecap="round" />
    {/* Larger invisible target for pointers. */}
    <circle cx={x} cy={y} r={11} fill="transparent" />
  </g>;
}

function dotRadius(id: UltimateJointId) {
  const kind = controlJoint(id)?.kind;
  if (kind === "root" || kind === "end") return 7;
  if (id.startsWith("clavicle_") || id.startsWith("toes_") || id.startsWith("neck") || id.startsWith("spine")) return 4.5;
  return 5.5;
}

function HandMap({ side, selected, onSelect }: { side: "l" | "r"; selected: UltimateJointId | null; onSelect: (id: UltimateJointId | null) => void }) {
  const t = useT();
  // The right hand sits on the screen's left, mirrored.
  const mx = (x: number) => (side === "r" ? 110 - x : x);
  const p = ([x, y]: readonly [number, number]): Point => [mx(x), y];
  const name = side === "l" ? t("왼손") : t("오른손");
  return <figure className="m-0 space-y-1">
    <svg viewBox="0 0 110 130" role="group" aria-label={t("{0} 지도", name)} className="block h-auto w-full overflow-visible">
      <rect x={Math.min(mx(30), mx(82))} y={62} width={52} height={50} rx={12} fill={SHAPE} />
      {DIGITS.map((digit) => <Taper key={digit.base} from={p(digit.line[0])} to={p(digit.line[1])} start={digit.width[0]} end={digit.width[1]} />)}
      {DIGITS.flatMap((digit) => digit.dots.map((dot, index) => {
        const id = `${digit.base}_${side}${index + 1}` as UltimateJointId;
        return <Dot key={id} id={id} at={p(dot)} r={4.6} selected={selected === id} onSelect={onSelect} />;
      }))}
    </svg>
    <figcaption className="text-center text-[11px] text-[var(--muted)]">{name}</figcaption>
  </figure>;
}

/**
 * Body map (선택 전용): pressing a dot selects that joint, the same as on the canvas;
 * pressing the selected dot again clears it. Shows every editable joint, the
 * hands' 15 knuckles each included. Limb segments taper from the joint that moves them.
 */
export function BodyMap({ selected, onSelect, pinned, pinsActive, onTogglePin }: {
  selected: UltimateJointId | null;
  onSelect: (id: UltimateJointId | null) => void;
  /** Pinned hands and feet: their locks show pressed. */
  pinned?: ReadonlySet<UltimateEffector>;
  /** Pins act in IK only. */
  pinsActive?: boolean;
  /** Without it, no locks are drawn. */
  onTogglePin?: (effector: UltimateEffector) => void;
}) {
  const t = useT();
  const at = (id: UltimateJointId) => BODY[id]!;
  return <div className="space-y-3">
    <div className="mx-auto grid w-full max-w-[340px] grid-cols-[1fr_1.9fr_1fr] items-center gap-1">
      <HandMap side="r" selected={selected} onSelect={onSelect} />
      <svg viewBox="0 0 200 300" role="group" aria-label={t("몸 지도")} className="block h-auto w-full overflow-visible">
        <g fill={SHAPE}>
          <circle cx={100} cy={26} r={19} />
          <rect x={83} y={56} width={34} height={92} rx={14} />
          <rect x={64} y={64} width={72} height={20} rx={10} />
          <rect x={75} y={143} width={50} height={26} rx={13} />
        </g>
        {(["r", "l"] as const).map((side) => {
          const j = (base: string) => `${base}_${side}` as UltimateJointId;
          const [wx, wy] = at(j("wrist"));
          const [ax, ay] = at(j("ankle"));
          return <g key={side}>
            {/* Upper arm from the shoulder, forearm from the elbow, thigh from the hip, shin from the knee. */}
            <Taper from={at(j("shoulder"))} to={at(j("elbow"))} start={16} end={8} />
            <Taper from={at(j("elbow"))} to={at(j("wrist"))} start={13} end={6} />
            <Taper from={at(j("hip"))} to={at(j("knee"))} start={22} end={10} />
            <Taper from={at(j("knee"))} to={at(j("ankle"))} start={17} end={7} />
            <ellipse cx={wx} cy={wy + 12} rx={7} ry={11} fill={SHAPE} />
            <ellipse cx={ax + (side === "l" ? 2 : -2)} cy={ay + 11} rx={8} ry={10} fill={SHAPE} />
          </g>;
        })}
        {(Object.keys(BODY) as UltimateJointId[]).map((id) => <Dot key={id} id={id} at={at(id)} r={dotRadius(id)} selected={selected === id} onSelect={onSelect} />)}
        {onTogglePin && (Object.keys(LOCKS) as UltimateEffector[]).map((effector) => <PinLock key={effector} effector={effector} pinned={!!pinned?.has(effector)} active={pinsActive ?? true} onToggle={onTogglePin} />)}
      </svg>
      <HandMap side="l" selected={selected} onSelect={onSelect} />
    </div>
    <ul aria-label={t("점 색")} className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[var(--muted)]">
      {([[t("오른쪽"), "var(--joint-right)"], [t("몸통"), "var(--joint-center)"], [t("왼쪽"), "var(--joint-left)"], [t("선택됨"), "var(--accent)"]] as const).map(([label, color]) => (
        <li key={label} className="flex items-center gap-1"><span aria-hidden="true" className="inline-block size-2 rounded-full" style={{ background: color }} />{t(label)}</li>
      ))}
    </ul>
  </div>;
}
