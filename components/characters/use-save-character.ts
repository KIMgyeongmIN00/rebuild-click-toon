"use client";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { invalidateCharacters } from "@/lib/data/queries";
import { useT } from "@/lib/i18n/client";
import { FRIENDLY, FriendlyError, friendlyMessage } from "@/lib/ui/friendly-error";
import { toast } from "@/lib/ui/toast";

/** 캐릭터 담기·빼기. `save` resolves to whether it worked. */
export function useSaveCharacter() {
  const t = useT();
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  async function save(id: string, on: boolean): Promise<boolean> {
    if (busy) return false;
    setBusy(true);
    try {
      const r = await fetch(`/api/characters/${id}/save`, { method: on ? "POST" : "DELETE" });
      if (!r.ok) throw new FriendlyError(r.status === 401 ? FRIENDLY.login : r.status === 403 ? FRIENDLY.agreementsRequired : r.status === 404 ? FRIENDLY.characterClosed : FRIENDLY.characterKeep);
      toast.success(on ? t("캐릭터를 담았어요. 작업실에서 바로 쓸 수 있어요.") : t("담은 캐릭터에서 뺐어요."));
      invalidateCharacters(client);
      // The work windows say whether each character is saved.
      void client.invalidateQueries({ queryKey: ["feed", "item"] });
      return true;
    } catch (e) {
      toast.error(friendlyMessage(e, FRIENDLY.characterKeep));
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { save, busy };
}
