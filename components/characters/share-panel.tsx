"use client";
import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useDialogFocus } from "@/lib/ui/use-dialog-focus";
import { invalidateCharacters } from "@/lib/data/queries";
import { useT } from "@/lib/i18n/client";
import { FRIENDLY, FriendlyError, friendlyMessage } from "@/lib/ui/friendly-error";
import { toast } from "@/lib/ui/toast";

/** The maker's switch for letting other members draw with a character. Turning it on asks for the right to share. */
export function SharePanel({ id, shared, onChange }: { id: string; shared: boolean; onChange: (shared: boolean) => void }) {
  const t = useT();
  const client = useQueryClient();
  const [asking, setAsking] = useState(false);
  const [rights, setRights] = useState(false);
  const [busy, setBusy] = useState(false);
  const form = useRef<HTMLDivElement>(null);
  useDialogFocus(form, asking);

  async function send(next: boolean) {
    if (busy) return;
    setBusy(true);
    try {
      const r = await fetch(`/api/characters/${id}/sharing`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(next ? { shared: true, rights } : { shared: false }) });
      if (!r.ok) throw new FriendlyError(r.status === 401 ? FRIENDLY.login : r.status === 403 ? FRIENDLY.agreementsRequired : r.status === 404 ? FRIENDLY.characterNotFound : r.status === 409 ? FRIENDLY.characterDrawing : FRIENDLY.characterShare);
      setAsking(false);
      onChange(next);
      invalidateCharacters(client);
      void client.invalidateQueries({ queryKey: ["feed", "item"] });
      toast.success(next ? t("이제 다른 작가도 이 캐릭터를 쓸 수 있어요.") : t("공유를 끝냈어요. 이미 만든 작품은 남아요."));
    } catch (e) {
      toast.error(friendlyMessage(e, FRIENDLY.characterShare));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="share-heading" className="space-y-3 rounded-lg border border-[var(--border)] p-4">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 id="share-heading" className="text-sm font-semibold">{t("다른 작가와 함께 쓰기")}</h2>
          <p className="mt-1 break-keep text-xs text-[var(--muted)]">{shared ? t("다른 작가가 이 캐릭터를 담아 그릴 수 있어요. 원작자로 내 이름이 보여요.") : t("지금은 나만 쓸 수 있어요.")}</p>
        </div>
        <Button variant="plain" type="button" role="switch" aria-checked={shared} aria-labelledby="share-heading" disabled={busy}
          onClick={() => { if (shared) void send(false); else { setRights(false); setAsking(true); } }} className="flex min-h-10 shrink-0 items-center gap-2 text-xs">
          <span>{shared ? t("공유 중") : t("꺼짐")}</span>
          <span aria-hidden="true" className={`flex h-6 w-11 items-center rounded-full p-1 transition ${shared ? "justify-end bg-[var(--accent)]" : "bg-[var(--muted)]"}`}><span className="h-4 w-4 rounded-full bg-[var(--surface)]" /></span>
        </Button>
      </div>
      {shared && (
        <Button variant="outline" size="sm" type="button" className="min-h-10" onClick={() => {
          void navigator.clipboard.writeText(`${window.location.origin}/characters/${id}`).then(() => toast.success(t("링크를 복사했어요")), () => toast.error(FRIENDLY.copyFailed));
        }}><Link2 aria-hidden="true" /> {t("캐릭터 링크 복사")}</Button>
      )}
      {asking && (
        <div className="fixed inset-0 z-[70] flex items-end justify-center bg-[var(--foreground)]/60 sm:items-center sm:p-6"
          onMouseDown={(event) => { if (event.target === event.currentTarget) setAsking(false); }} onKeyDown={(event) => { if (event.key === "Escape") setAsking(false); }}>
          <div ref={form} role="dialog" aria-modal="true" aria-labelledby="share-ask" className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-xl bg-[var(--background)] p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-xl sm:rounded-xl sm:pb-6">
            <h2 id="share-ask" className="text-lg font-semibold leading-snug tracking-tight">{t("이 캐릭터를 공유할까요?")}</h2>
            <ul className="mt-3 list-disc space-y-2 break-keep pl-5 text-sm text-[var(--muted)]">
              <li>{t("이름, 그림과 설정이 다른 작가에게 보이고, 그 작가의 그림에 쓰여요.")}</li>
              <li>{t("클릭툰 안에서는 상업적인 작품에도 쓸 수 있어요. 클릭툰 밖의 상업적 이용은 나에게 따로 허락받아야 해요.")}</li>
              <li>{t("언제든 끌 수 있어요. 끄기 전에 만들어진 작품은 남아요.")}</li>
            </ul>
            <label className="mt-4 flex min-h-10 cursor-pointer items-start gap-3 text-sm">
              <input type="checkbox" checked={rights} disabled={busy} onChange={(event) => setRights(event.target.checked)} className="h-5 w-5 shrink-0 accent-[var(--accent)]" />
              <span className="break-keep">{t("내가 만들었거나 공유할 권한이 있는 캐릭터예요")}
                <span className="mt-1 block text-xs text-[var(--muted)]">{t("권한 없는 캐릭터를 올리거나 공유해 생긴 책임은 올린 회원에게 있어요.")}</span></span>
            </label>
            <div className="mt-5 flex justify-end gap-2">
              <Button type="button" variant="secondary" size="lg" onClick={() => setAsking(false)}>{t("취소")}</Button>
              <Button type="button" size="lg" disabled={!rights || busy} onClick={() => void send(true)}>{t("공유하기")}</Button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
