"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "@/lib/ui/toast";
import { queryKeys, savedPosesQuery, type AccountSavedPose, type PoseCollection } from "@/lib/data/queries";
import { addSavedScene, clearSavedScenes, deleteSavedScene, listSavedScenes, savedPayload, type SavedSceneInput, type Visibility } from "./saved-scenes";
import { FRIENDLY, serverMessage } from "@/lib/ui/friendly-error";

export type SaveExtras = { thumbDataUrl?: string | null; collectionId?: string | null; newCollection?: string | null; visibility?: Visibility; resultGenerationId?: string | null; description?: string | null };

/**
 * Saved poses for the workroom (W14). Signed in: the account, through the
 * API; visitors: this browser. Right after sign-in, browser saves move into
 * the account once and the browser copy is cleared.
 */
export function useSavedPoses(authed: boolean | null) {
  const client = useQueryClient();
  const account = useQuery({ ...savedPosesQuery, enabled: authed === true });
  const [local, setLocal] = useState<AccountSavedPose[]>([]);

  useEffect(() => {
    if (authed !== false) return;
    const refresh = () => setLocal(listSavedScenes());
    refresh();
    window.addEventListener("clicktoon:saved-scenes", refresh);
    window.addEventListener("storage", refresh);
    return () => { window.removeEventListener("clicktoon:saved-scenes", refresh); window.removeEventListener("storage", refresh); };
  }, [authed]);

  const importing = useRef(false);
  useEffect(() => {
    if (authed !== true || importing.current) return;
    const pending = listSavedScenes();
    if (!pending.length) return;
    importing.current = true;
    void (async () => {
      const response = await fetch("/api/saved-poses/import", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ items: pending }) }).catch(() => null);
      const body = await response?.json().catch(() => ({}));
      if (!response?.ok) { importing.current = false; return; }
      clearSavedScenes();
      void client.invalidateQueries({ queryKey: queryKeys.savedPoses });
      if (body.moved) toast.success(`이 브라우저에 저장했던 자세 ${body.moved}개를 계정으로 옮겼어요.`);
    })();
  }, [authed, client]);

  /** Returns an error message, or null on success. */
  const save = useCallback(async (input: SavedSceneInput, extras: SaveExtras = {}): Promise<string | null> => {
    if (authed !== true) {
      try { addSavedScene(input); return null; } catch { return "이 브라우저에 저장하지 못했어요. 브라우저 저장 공간이나 시크릿 모드를 확인해 주세요."; }
    }
    let collectionId = extras.collectionId ?? null;
    if (extras.newCollection) {
      const created = await fetch("/api/collections", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: extras.newCollection }) }).catch(() => null);
      const body = await created?.json().catch(() => ({}));
      if (!created?.ok) return serverMessage(created?.status ?? 0, body, FRIENDLY.collectionCreate);
      collectionId = body.item.id;
    }
    const response = await fetch("/api/saved-poses", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: input.name, scope: input.scope, tags: input.tags, data: savedPayload(input), collectionId, visibility: extras.visibility ?? "private", resultGenerationId: extras.resultGenerationId ?? null, description: extras.description ?? null, thumbDataUrl: extras.thumbDataUrl ?? null }),
    }).catch(() => null);
    const body = await response?.json().catch(() => ({}));
    if (!response?.ok) return serverMessage(response?.status ?? 0, body, FRIENDLY.poseSaveFailed);
    void client.invalidateQueries({ queryKey: queryKeys.savedPoses });
    if (extras.visibility && extras.visibility !== "private") void client.invalidateQueries({ queryKey: ["feed"] });
    return null;
  }, [authed, client]);

  const remove = useCallback(async (id: string) => {
    if (authed !== true) { deleteSavedScene(id); return; }
    const response = await fetch(`/api/saved-poses/${id}`, { method: "DELETE" }).catch(() => null);
    if (!response?.ok) { toast.error(FRIENDLY.deleteFailed); return; }
    void client.invalidateQueries({ queryKey: queryKeys.savedPoses });
  }, [authed, client]);

  const items: AccountSavedPose[] = authed === true ? account.data?.items ?? [] : local;
  const collections: PoseCollection[] = authed === true ? account.data?.collections ?? [] : [];
  return { items, collections, save, remove, inAccount: authed === true };
}

/** Shrinks a canvas capture to a small WebP thumbnail (W16). */
export async function thumbnailFromCapture(dataUrl: string, size = 320): Promise<string | null> {
  if (!dataUrl) return null;
  const image = new Image();
  image.src = dataUrl;
  try { await image.decode(); } catch { return null; }
  const scale = Math.min(1, size / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/webp", 0.8);
}
