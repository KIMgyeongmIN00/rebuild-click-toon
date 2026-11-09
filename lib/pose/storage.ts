"use client";
import {
  DEFAULT_POSE,
  MAX_FIGURES,
  POSE_STORAGE_KEY,
  PoseState,
  parsePoseState,
} from "@/types/pose";

// 새 리그 작업은 별도 키에 저장하여 기존 장면을 덮어쓰지 않는다.
const ULTIMATE_POSE_STORAGE_KEY = "clicktoon:pose:ultimate:last:v2";
const PREVIOUS_ULTIMATE_POSE_STORAGE_KEY = "clicktoon:pose:ultimate:last:v1";

export function savePose(pose: PoseState) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(ULTIMATE_POSE_STORAGE_KEY, JSON.stringify(pose));
}

export function loadPose(): PoseState {
  if (typeof window === "undefined") return DEFAULT_POSE;
  const raw = window.localStorage.getItem(ULTIMATE_POSE_STORAGE_KEY)
    ?? window.localStorage.getItem(PREVIOUS_ULTIMATE_POSE_STORAGE_KEY)
    ?? window.localStorage.getItem(POSE_STORAGE_KEY);
  if (!raw) return DEFAULT_POSE;
  try {
    const restored = parsePoseState(JSON.parse(raw));
    // 신규 리그로 이미 작업한 장면만 이어 쓴다. 레거시/혼합 장면은
    // 변환하지 않으며 원본 키를 남겨 사용자의 기존 작업을 보존한다.
    return restored.figures.length <= MAX_FIGURES && restored.figures.every((figure) => figure.ultimateRigPose)
      ? restored
      : DEFAULT_POSE;
  } catch {
    return DEFAULT_POSE;
  }
}

export function clearPose() {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(ULTIMATE_POSE_STORAGE_KEY);
}
