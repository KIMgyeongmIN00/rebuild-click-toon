"use client";
import { MAX_FIGURES, PoseState } from "@/types/pose";
import { Provider } from "@/lib/providers/types";

// 미로그인 상태에서 "이미지 생성"을 누른 시점의 스냅샷. 가입/로그인 후 작업실로
// 돌아오면 이 장면을 복원하고, 이어서 생성할지 알림으로 묻는다(자동 생성하지 않음).
//
// 등장인물은 pose.figures[].characterId에 들어 있다 — 별도 필드로 들고 있지 않다.

/** A public work opened in the workshop. `scene`: its poses as they arrived (`posesOf`), null until they are in the scene. */
export type SceneSource = { kind: "result" | "pose"; id: string; mode: "full" | "composition"; scene: string | null };

/** The figures' poses and places, without who plays them. */
export const posesOf = (pose: PoseState): string => JSON.stringify(pose.figures.map(({ id, characterId, ...figure }) => { void id; void characterId; return figure; }));

const KEY = "omc:pending-generation";

export type PendingGeneration = {
  provider: Provider;
  extraPrompt: string;
  pose: PoseState;
  /** The public work the scene came from. */
  source?: SceneSource | null;
  createdAt: number;
};

export function savePendingGeneration(
  p: Omit<PendingGeneration, "createdAt">,
): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...p, createdAt: Date.now() }));
  } catch {
    /* 용량 초과 등 — 자동 재개만 포기 */
  }
}

// 읽으면서 제거(1회성). 30분 지난 스냅샷은 무시.
export function takePendingGeneration(): PendingGeneration | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as PendingGeneration;
    if (Date.now() - p.createdAt > 30 * 60 * 1000) {
      localStorage.removeItem(KEY);
      return null;
    }
    // 이전 모델의 대기 요청을 신규 작업실에 자동 복원하거나 실행하지 않는다.
    // 값은 그대로 보존하고 사용자가 새 요청을 만들 때만 교체한다.
    if (!Array.isArray(p.pose?.figures) || !p.pose.figures.length || p.pose.figures.length > MAX_FIGURES ||
        !p.pose.figures.every((figure) => figure.ultimateRigPose)) return null;
    localStorage.removeItem(KEY);
    return p;
  } catch {
    return null;
  }
}

/**
 * 로컬 캐릭터 id(local:*)를 서버 uuid로 바꿔 끼운다.
 *
 * 가입 직후 로컬 캐릭터가 서버로 이관되면 id가 전부 바뀐다. 장면에 선 피규어
 * **전원**을 갈아 끼워야 한다 — 하나라도 local:* 로 남으면 그 캐릭터를 찾지
 * 못해 생성이 404로 실패한다.
 */
export function remapFigureCharacters(
  pose: PoseState,
  mapping: Map<string, string>,
): PoseState {
  return {
    ...pose,
    figures: pose.figures.map((f) => ({
      ...f,
      characterId: f.characterId
        ? (mapping.get(f.characterId) ?? f.characterId)
        : null,
    })),
  };
}
