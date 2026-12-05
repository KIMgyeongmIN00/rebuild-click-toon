import type { FigureLayout } from "@/types/pose";

// 생성 전 "인물이 출력 프레임 밖에 있다" 확인을 띄울지 정한다.
// 좌표는 캡처 시점 화면 정규화 값(0~1이 출력 프레임 안)이다.

type Point = [number, number];

const inFrame = ([x, y]: Point) => x >= 0 && x <= 1 && y >= 0 && y <= 1;

/**
 * 한 피규어가 프레임에서 사실상 빠졌는지.
 *
 * - 머리와 가슴이 프레임 안이면 허리 아래를 일부러 자른 구도로 보고 묻지 않는다.
 * - 좌표가 하나도 안 보이면(전부 밖) 묻는다.
 * - 머리와 골반이 둘 다 밖이면 대부분 빠진 것으로 보고 묻는다.
 * - 머리·골반 중 하나라도 좌표가 없으면, 아는 지점의 절반 이상이 밖일 때 묻는다.
 * - landmarks가 없는 옛 캡처는 인물 중심(x, y)이 밖일 때만 묻는다(이전 동작).
 */
export function isFigureOutOfFrame(figure: Pick<FigureLayout, "x" | "y" | "landmarks">): boolean {
  const marks = figure.landmarks;
  const known = marks ? (Object.values(marks).filter(Boolean) as Point[]) : [];
  if (!marks || !known.length) return !inFrame([figure.x, figure.y]);

  const { head, chest, hips } = marks;
  if (head && chest && inFrame(head) && inFrame(chest)) return false;

  const inside = known.filter(inFrame).length;
  if (inside === 0) return true;
  if (head && hips) return !inFrame(head) && !inFrame(hips);
  return inside * 2 <= known.length;
}

/** 확인이 필요한 피규어의 layout 순번(0부터). 비어 있으면 묻지 않는다. */
export function figuresOutOfFrame(layout: Pick<FigureLayout, "x" | "y" | "landmarks">[]): number[] {
  return layout.flatMap((figure, index) => (isFigureOutOfFrame(figure) ? [index] : []));
}
