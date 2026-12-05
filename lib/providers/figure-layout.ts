import { FigureLayout } from "@/types/pose";

// 캡처 시점 화면 좌표를 사람이 읽는 위치 서술로 바꾼다.
//
// 합성 렌더는 마네킹 여러 체가 한 장에 들어 있고, 이미지 API에는 "이 이미지의
// 이 부분이 저 캐릭터"라고 지정할 수단이 없다. 그래서 이 서술이 마네킹과
// 캐릭터를 잇는 유일한 단서다 — 반드시 서로 겹치지 않아야 한다.

const LEFT_EDGE = 0.33;
const RIGHT_EDGE = 0.67;
// 좌우가 이보다 가까우면 같은 구역으로 보고 카메라 거리로 갈라 준다.
const SAME_BAND = 0.15;

function horizontal(x: number): string {
  if (x < LEFT_EDGE) return "on the LEFT";
  if (x > RIGHT_EDGE) return "on the RIGHT";
  return "in the CENTER";
}

function ordinal(n: number): string {
  if (n === 1) return "1st";
  if (n === 2) return "2nd";
  if (n === 3) return "3rd";
  return `${n}th`;
}

/** layout과 같은 순서로 각 피규어의 위치 서술을 돌려준다. */
export function describeFigurePlacement(layout: FigureLayout[]): string[] {
  const base = layout.map((f, i) => {
    const where = horizontal(f.x);
    // 같은 좌우 구역에 다른 피규어가 있으면 앞/뒤로 보강한다.
    const rivals = layout.filter(
      (o, j) => j !== i && Math.abs(o.x - f.x) < SAME_BAND,
    );
    if (!rivals.length) return where;
    if (rivals.every((o) => f.depth < o.depth))
      return `${where}, nearer to the camera`;
    if (rivals.every((o) => f.depth > o.depth))
      return `${where}, farther from the camera`;
    return `${where}, at the middle depth`;
  });

  // 두 피규어가 완전히 겹쳐 서술이 같아지면 매핑이 무의미해진다. 그럴 때만
  // 화면 왼쪽부터 센 순번을 덧붙여 유일성을 보장한다.
  const duplicated = new Set(
    base.filter((d, i) => base.indexOf(d) !== i),
  );
  if (!duplicated.size) return base;

  const leftToRight = layout
    .map((f, i) => ({ i, x: f.x }))
    .sort((a, b) => a.x - b.x);
  const rank = new Map(leftToRight.map((e, n) => [e.i, n + 1]));

  return base.map((d, i) =>
    duplicated.has(d) ? `${d} (${ordinal(rank.get(i)!)} from the left)` : d,
  );
}

// ── 구도(잘림) ──
// 캡처 시점 주요 신체 지점(layout.landmarks)이 출력 프레임 안에 있는지로 반신·전신
// 같은 잘림을 판단한다. 좌표가 없는 옛 요청은 null — 프롬프트에 구도 지시를 넣지 않는다.

type Landmarks = NonNullable<FigureLayout["landmarks"]>;
export type BodyPart = keyof Landmarks;

/** 머리 → 발 순서. */
const BODY_ORDER: BodyPart[] = ["head", "chest", "hips", "knees", "feet"];

/** 머리부터 이어서 보이는 마지막 부위 → 샷 이름. */
const SHOT_BY_LAST_VISIBLE: Record<BodyPart, string> = {
  feet: "FULL BODY",
  knees: "KNEES-UP",
  hips: "WAIST-UP",
  chest: "CHEST-UP",
  head: "HEAD-ONLY",
};

export type FigureFraming = {
  /**
   * 표준 샷 이름. 머리부터 이어서 보이고 그 아래는 모두 프레임 밖일 때만 붙인다.
   * 누운 자세처럼 순서가 맞지 않거나, 발 좌표가 없어 전신 여부를 모르면 null.
   */
  shot: string | null;
  /** 프레임 안/밖 부위(머리 → 발 순서, 좌표가 있는 것만). */
  inside: BodyPart[];
  outside: BodyPart[];
  /** 부위가 넘어간 프레임 가장자리. */
  edges: ("left" | "right" | "top" | "bottom")[];
  /** 보이는 부분의 세로 범위(프레임 높이 대비 %, 10 단위). 잴 수 없으면 null. */
  heightPercent: number | null;
};

const inFrame = ([x, y]: [number, number]) => x >= 0 && x <= 1 && y >= 0 && y <= 1;

/** 한 피규어의 잘림·가장자리·크기. 좌표가 하나도 없으면 null. */
export function describeFigureFraming(landmarks: FigureLayout["landmarks"]): FigureFraming | null {
  if (!landmarks) return null;
  const known = BODY_ORDER.filter((k) => landmarks[k]);
  if (!known.length) return null;

  const inside = known.filter((k) => inFrame(landmarks[k]!));
  const outside = known.filter((k) => !inFrame(landmarks[k]!));

  const last = inside[inside.length - 1];
  const contiguousFromHead = inside.length > 0 && inside[0] === "head" && inside.every((k, i) => k === known[i]);
  // 발 좌표 없이 마지막 부위까지 보이면 그 아래가 잘렸는지 알 수 없다.
  const undetermined = outside.length === 0 && last !== "feet";
  const shot = contiguousFromHead && !undetermined ? SHOT_BY_LAST_VISIBLE[last] : null;

  const edges = new Set<FigureFraming["edges"][number]>();
  for (const k of outside) {
    const [x, y] = landmarks[k]!;
    if (x < 0) edges.add("left");
    if (x > 1) edges.add("right");
    if (y < 0) edges.add("top");
    if (y > 1) edges.add("bottom");
  }

  // 보이는 부분은 넘어간 가장자리까지 이어진다.
  const ys = inside.map((k) => landmarks[k]![1]);
  if (ys.length && edges.has("top")) ys.push(0);
  if (ys.length && edges.has("bottom")) ys.push(1);
  const heightPercent = ys.length > 1 ? Math.round((Math.max(...ys) - Math.min(...ys)) * 10) * 10 : null;

  return { shot, inside, outside, edges: [...edges], heightPercent };
}
