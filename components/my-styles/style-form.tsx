"use client";

import { useT } from "@/lib/i18n/client";
import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "@/lib/ui/toast";
import { Check, Plus, Trash2, X } from "lucide-react";
import { acceptedImages } from "@/components/characters/image-drop";
import { Button, ButtonLink } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { queryKeys } from "@/lib/data/queries";
import { DRAWING_STYLE_IMAGES, DRAWING_STYLE_NAME, type DrawingStyle, type DrawingStyles } from "@/lib/drawing-styles";
import { fileUrl } from "@/lib/image/file-url";
import { ALLOWED_MIME } from "@/lib/storage/character-upload";
import { FRIENDLY, FriendlyError, friendlyMessage } from "@/lib/ui/friendly-error";
import { useHydrated } from "@/lib/ui/use-hydrated";
import { useUnloadGuard } from "@/lib/ui/use-unload-guard";

const TIPS = ["한 가지 그림체로 그린 그림", "인물이 크고 또렷한 그림", "말풍선·글자·워터마크가 없는 그림", "얼굴과 전신처럼 서로 다른 장면"];

type Loaded<T> = { data: T | undefined; isPending: boolean; isError: boolean; error: unknown };

/** What stands in the place of the form until it can be used. */
export function StyleFormShell({ session, styles, children }: { session: Loaded<{ id: string } | null>; styles: Loaded<DrawingStyles>; children: ReactNode }) {
  const t = useT();
  const hydrated = useHydrated();
  return (
    <main className="mx-auto w-full max-w-3xl px-5 py-10 sm:px-8 sm:py-12">
      {hydrated && !session.isPending && !session.data ? (
        <EmptyState title={t("로그인하면 내 그림체를 만들 수 있어요")} action={<ButtonLink href="/login?next=/my-styles">{t("로그인")}</ButtonLink>} />
      ) : styles.isError ? <EmptyState>{t(friendlyMessage(styles.error, FRIENDLY.drawingStylesLoad))}</EmptyState>
        : !styles.data ? <div role="status" aria-label={t("불러오는 중")} className="h-96 animate-pulse rounded-lg bg-[var(--surface-2)] motion-reduce:animate-none" />
        : !styles.data.available ? <EmptyState title={t("아직 준비하고 있어요")}>{t("곧 내 그림을 올려 그림체를 만들 수 있어요.")}</EmptyState>
        : children}
    </main>
  );
}

/** A new style, or `style` to rename it, change its pictures or delete it. */
export function StyleForm({ style }: { style?: DrawingStyle }) {
  const t = useT();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { confirm, dialog } = useConfirm();
  const [name, setName] = useState(style?.name ?? "");
  const [kept, setKept] = useState(style?.images ?? []);
  const [files, setFiles] = useState<File[]>([]);
  const [rights, setRights] = useState(false);
  const [asked, setAsked] = useState(false);
  const [busy, setBusy] = useState<"save" | "delete" | null>(null);

  const count = kept.length + files.length;
  const changed = files.length > 0 || kept.length !== (style?.images.length ?? 0) || name.trim() !== (style?.name ?? "");
  useUnloadGuard(changed && !busy);
  const missing = !count ? t("그림을 1장 이상 넣어 주세요.") : !name.trim() ? t("그림체 이름을 적어 주세요.")
    : files.length && !rights ? t("직접 그렸거나 써도 되는 그림인지 확인해 주세요.") : "";

  async function send(action: "save" | "delete", request: () => Promise<Response>, fallback: string, done: string) {
    setBusy(action);
    try {
      const response = await request();
      if (!response.ok) {
        const { code } = await response.json().catch(() => ({}));
        throw new FriendlyError(code === "DRAWING_STYLE_LIMIT" ? FRIENDLY.drawingStyleLimit : code === "AGREEMENTS_REQUIRED" ? FRIENDLY.agreementsRequired : response.status === 404 ? FRIENDLY.drawingStyleNotFound : fallback);
      }
      await queryClient.invalidateQueries({ queryKey: queryKeys.drawingStyles });
      toast.success(done);
      router.push("/my-styles");
    } catch (error) {
      toast.error(friendlyMessage(error, fallback));
      setBusy(null);
    }
  }

  function save() {
    if (missing) return setAsked(true);
    const form = new FormData();
    form.set("name", name.trim());
    for (const image of kept) form.append("keep", image.key);
    for (const file of files) form.append("file", file);
    if (files.length) form.set("rights", String(rights));
    void send("save", () => fetch(style ? `/api/drawing-styles/${style.id}` : "/api/drawing-styles", { method: style ? "PATCH" : "POST", body: form }), FRIENDLY.drawingStyleSave, style ? t("그림체를 바꿨어요.") : t("그림체를 만들었어요."));
  }

  async function remove() {
    if (!style || !await confirm({ title: t("'{0}' 그림체를 지울까요?", style.name), description: t("올린 그림도 함께 지워지고 되돌릴 수 없어요. 이 그림체로 만든 작품은 그대로 남아요."), confirmLabel: t("지우기"), tone: "danger" })) return;
    void send("delete", () => fetch(`/api/drawing-styles/${style.id}`, { method: "DELETE" }), FRIENDLY.drawingStyleDelete, t("그림체를 지웠어요."));
  }

  const tile = "relative aspect-[3/4] overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface-2)]";
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">{style ? t("그림체 관리") : t("내 그림을 올려 주세요")}</h1>
      <p className="mt-2 break-keep text-sm text-[var(--muted)]">{t("선과 색칠 느낌만 따라 그려요. 그림 속 인물이나 옷은 따라 그리지 않아요.")}</p>
      <div className="mt-6 space-y-6">
        <section aria-labelledby="style-pictures" className="space-y-2">
          <h2 id="style-pictures" className="text-sm font-semibold">{t("그림")} <span className="ml-1 text-xs font-normal tabular-nums text-[var(--muted)]">{t("{0}/{1}장", count, DRAWING_STYLE_IMAGES)}</span></h2>
          <div className="grid grid-cols-3 gap-3">
            {kept.map((image, i) => (
              <div key={image.key} className={tile}>
                {/* eslint-disable-next-line @next/next/no-img-element -- private picture */}
                {image.url && <img src={image.url} alt={t("그림 {0}", i + 1)} className="h-full w-full object-cover object-top" />}
                <Button variant="glass" size="iconSm" type="button" disabled={!!busy} aria-label={t("그림 {0} 빼기", i + 1)} onClick={() => setKept(kept.filter((item) => item !== image))} className="absolute right-1 top-1 pointer-coarse:size-10"><X /></Button>
              </div>
            ))}
            {files.map((file, i) => (
              <div key={fileUrl(file)} className={tile}>
                {/* eslint-disable-next-line @next/next/no-img-element -- local preview */}
                <img src={fileUrl(file)} alt={t("그림 {0}", kept.length + i + 1)} className="h-full w-full object-cover object-top" />
                <Button variant="glass" size="iconSm" type="button" disabled={!!busy} aria-label={t("그림 {0} 빼기", kept.length + i + 1)} onClick={() => setFiles(files.filter((item) => item !== file))} className="absolute right-1 top-1 pointer-coarse:size-10"><X /></Button>
              </div>
            ))}
            {count < DRAWING_STYLE_IMAGES && (
              <label className="flex aspect-[3/4] cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-[var(--border)] p-2 text-center text-xs text-[var(--muted)] transition focus-within:ring-2 focus-within:ring-[var(--accent)]/50 hover:border-[var(--accent)]">
                <input type="file" multiple disabled={!!busy} accept={ALLOWED_MIME.join(",")} aria-label={t("그림 넣기")} className="sr-only"
                  onChange={(event) => { setFiles([...files, ...acceptedImages(event.target.files)].slice(0, DRAWING_STYLE_IMAGES - kept.length)); event.target.value = ""; }} />
                <Plus size={18} aria-hidden="true" /><span className="break-keep">{t("그림 넣기")}</span>
              </label>
            )}
          </div>
        </section>
        <section aria-labelledby="style-tips" className="rounded-lg bg-[var(--surface-2)] p-4">
          <h2 id="style-tips" className="text-sm font-semibold">{t("잘 되는 그림")}</h2>
          <ul className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
            {TIPS.map((tip) => <li key={tip} className="flex items-start gap-2"><Check size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-[var(--accent)]" />{t(tip)}</li>)}
          </ul>
        </section>
        <div className="space-y-2">
          <Label htmlFor="style-name">{t("그림체 이름")}</Label>
          <Input id="style-name" value={name} maxLength={DRAWING_STYLE_NAME} disabled={!!busy} onChange={(event) => setName(event.target.value)} placeholder={t("예: 내 웹툰 1화")} className="h-10" />
        </div>
        {files.length > 0 && (
          <label className="flex min-h-10 cursor-pointer items-center gap-3 text-sm">
            <input type="checkbox" checked={rights} disabled={!!busy} onChange={(event) => setRights(event.target.checked)} className="h-5 w-5 shrink-0 accent-[var(--accent)]" />
            <span className="break-keep">{t("모두 내가 그렸거나 사용 권한이 있는 그림이에요")}
              <span className="block text-xs text-[var(--muted)]">{t("다른 작가의 그림은 허락 없이 올릴 수 없어요.")}</span></span>
          </label>
        )}
      </div>
      <p role="alert" className="mt-6 text-sm text-[var(--danger)]">{asked ? t(missing) : ""}</p>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        {style ? <Button type="button" variant="ghost" size="lg" disabled={!!busy} onClick={() => void remove()} className="text-[var(--danger)]"><Trash2 aria-hidden="true" /> {t("지우기")}</Button> : <span />}
        <div className="flex gap-3">
          <ButtonLink size="lg" variant="outline" href="/my-styles">{t("취소")}</ButtonLink>
          <Button type="button" size="lg" disabled={!!busy || (!!style && !changed)} onClick={save}>{busy === "save" ? t("저장하는 중…") : style ? t("저장") : t("만들기")}</Button>
        </div>
      </div>
      {dialog}
    </>
  );
}
