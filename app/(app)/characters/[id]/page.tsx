"use client";
import { useT } from "@/lib/i18n/client";
import { useQueryClient } from "@tanstack/react-query";
import { invalidateCharacters } from "@/lib/data/queries";
import { use, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "@/lib/ui/toast";
import { FRIENDLY, FriendlyError, friendlyMessage } from "@/lib/ui/friendly-error";
import { Edit3, Minus, Plus, Trash2, Wand2 } from "lucide-react";
import { Button, ButtonLink } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { ResultThumb } from "@/components/result-thumb";
import {
  CharacterFormFields,
  CharacterFormValue,
} from "@/components/characters/character-form";
import { AuthorLink } from "@/components/profile/creator-avatar";
import { SharePanel } from "@/components/characters/share-panel";
import { useSaveCharacter } from "@/components/characters/use-save-character";
import { CharacterWithUrls, GenerationWithUrl } from "@/types/character";
import { EmptyState } from "@/components/ui/empty-state";

export default function CharacterDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const t = useT();
  const { id } = use(params);
  const router = useRouter();
  const queryClient = useQueryClient();
  const [character, setCharacter] = useState<(CharacterWithUrls & { side_url?: string | null; back_url?: string | null }) | null>(null);
  const [generations, setGenerations] = useState<GenerationWithUrl[]>([]);
  const [drawings, setDrawings] = useState<GenerationWithUrl[]>([]);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<CharacterFormValue | null>(null);
  const [saving, setSaving] = useState(false);
  // One delete per press, from the question to the response.
  const deleting = useRef(false);
  const { confirm, dialog: confirmDialog } = useConfirm();
  const { save: keep, busy: keeping } = useSaveCharacter();
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const r = await fetch(`/api/characters/${id}`);
        const json = await r.json();
        if (!r.ok) throw new FriendlyError(r.status === 401 ? FRIENDLY.login : r.status === 404 ? FRIENDLY.characterNotFound : FRIENDLY.charactersLoad);
        setCharacter(json.character);
        setGenerations(json.generations ?? []);
        setDrawings(json.drawings ?? []);
      } catch (e) {
        setFailed(friendlyMessage(e, FRIENDLY.charactersLoad));
      }
    })();
  }, [id]);

  function startEdit() {
    if (!character) return;
    setDraft({ name: character.name, meta: character.meta });
    setEditing(true);
  }

  async function saveEdit() {
    if (!draft) return;
    setSaving(true);
    try {
      const r = await fetch(`/api/characters/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: draft.name, meta: draft.meta }),
      });
      if (!r.ok) throw new FriendlyError(r.status === 401 ? FRIENDLY.login : r.status === 400 ? FRIENDLY.characterInput : FRIENDLY.characterSave);
      toast.success(t("저장 완료"));
      invalidateCharacters(queryClient);
      setCharacter((c) =>
        c ? { ...c, name: draft.name, meta: draft.meta } : c,
      );
      setEditing(false);
    } catch (e) {
      toast.error(friendlyMessage(e, FRIENDLY.characterSave));
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (deleting.current) return;
    deleting.current = true;
    try {
      const ok = await confirm({
        title: t("캐릭터를 삭제할까요?"),
        description: t("기존 생성 결과와 작업 이력은 그대로 남아요."),
        confirmLabel: t("삭제하기"),
        tone: "danger",
      });
      if (ok) await deleteCharacter();
    } finally {
      deleting.current = false;
    }
  }

  async function deleteCharacter() {
    try {
      const r = await fetch(`/api/characters/${id}`, { method: "DELETE" });
      if (!r.ok) throw new FriendlyError(r.status === 401 ? FRIENDLY.login : FRIENDLY.characterDelete);
      toast.success(t("삭제 완료"));
      invalidateCharacters(queryClient);
      router.replace("/characters");
    } catch (e) {
      toast.error(friendlyMessage(e, FRIENDLY.characterDelete));
    }
  }

  if (failed) {
    return (
      <main className="mx-auto w-full max-w-5xl px-6 py-8">
        <EmptyState action={failed === FRIENDLY.login
          ? <ButtonLink href={`/login?next=${encodeURIComponent(`/characters/${id}`)}`}>{t("로그인")}</ButtonLink>
          : <ButtonLink href="/characters" variant="outline">{t("캐릭터 보관함")}</ButtonLink>}>{t(failed)}</EmptyState>
      </main>
    );
  }

  if (!character) {
    return (
      <main className="mx-auto w-full max-w-5xl px-6 py-8">
        <div className="animate-pulse text-sm text-[var(--muted)]">{t("불러오는 중…")}</div>
      </main>
    );
  }

  const shared = character.shared;
  async function toggleSaved() {
    if (!shared) return;
    if (await keep(id, !shared.saved)) setCharacter((c) => c?.shared ? { ...c, shared: { ...c.shared, saved: !shared.saved } } : c);
  }

  return (
    <main className="mx-auto w-full max-w-5xl px-6 py-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">{character.name}</h1>
          <p className="text-sm text-[var(--muted)]">
            {character.meta.mainConcept}
          </p>
          {shared && <p className="mt-1 flex items-center gap-1 text-xs text-[var(--muted)]"><span>{t("원작")}</span><AuthorLink author={shared.maker} fallback="클릭툰 작가" /></p>}
        </div>
        <div className="flex items-center gap-2">
          {!character.pending && (!shared || shared.saved) && <ButtonLink href={`/workshop?character=${character.id}`}>
              <Wand2 /> {t("포즈 생성")}
            </ButtonLink>}
          {shared && <Button variant={shared.saved ? "outline" : "default"} disabled={keeping} onClick={() => void toggleSaved()}>
            {shared.saved ? <><Minus /> {t("담은 캐릭터에서 빼기")}</> : <><Plus /> {t("캐릭터 담기")}</>}
          </Button>}
          {!shared && <><Button variant="outline" onClick={startEdit}>
            <Edit3 /> {t("편집")}
          </Button>
          <Button variant="danger" onClick={remove}>
            <Trash2 /> {t("삭제")}
          </Button></>}
        </div>
      </div>

      <div className="grid gap-6 md:grid-cols-[320px_1fr]">
        <div className="space-y-2 self-start">
          <div className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--stage)]">
            {character.ref_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={character.ref_url}
                alt={character.name}
                className="block max-h-[70vh] w-full object-contain"
              />
            ) : <p className="bg-[var(--surface-2)] px-4 py-24 text-center text-sm text-[var(--muted)]">{t("아직 그리는 중이에요. 잠시 후 새로고침해 주세요.")}</p>}
          </div>
          {(character.side_url || character.back_url) && (
            <div className="grid grid-cols-2 gap-2">
              {([[t("옆"), character.side_url], [t("뒤"), character.back_url]] as const).map(([label, url]) => url && (
                <figure key={label} className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={url} alt={t("{0} {1}모습", character.name, t(label))} className="aspect-[3/4] w-full object-contain" />
                  <figcaption className="p-2 text-center text-[11px] text-[var(--muted)]">{t(label)}</figcaption>
                </figure>
              ))}
            </div>
          )}
        </div>
        <div className="space-y-4">
          {!shared && !character.pending && character.visibility && (
            <SharePanel id={character.id} shared={character.visibility === "shared"} onChange={(on) => setCharacter((c) => c ? { ...c, visibility: on ? "shared" : "private" } : c)} />
          )}
          {!editing && (
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <Meta label={t("성별")} value={character.meta.gender ?? "—"} />
              <Meta
                label={t("비율")}
                value={
                  character.meta.proportions?.heads
                    ? t("{0}등신", character.meta.proportions.heads)
                    : "—"
                }
              />
              <Meta
                label={t("체형")}
                value={character.meta.proportions?.build ?? "—"}
              />
              <Meta
                label={t("체형 메모")}
                value={character.meta.proportions?.buildNotes ?? "—"}
              />
              <Meta
                className="col-span-2"
                label={t("스타일 노트")}
                value={character.meta.styleNotes ?? "—"}
              />
              <Meta
                className="col-span-2"
                label={t("태그")}
                value={
                  (character.meta.tags ?? []).join(", ") || "—"
                }
              />
            </dl>
          )}
          {editing && draft && (
            <div className="space-y-4">
              <CharacterFormFields value={draft} onChange={setDraft} />
              <div className="flex justify-end gap-2">
                <Button
                  variant="ghost"
                  onClick={() => setEditing(false)}
                  disabled={saving}
                >
                  {t("취소")}
                </Button>
                <Button onClick={saveEdit} disabled={saving}>
                  {saving ? t("저장 중…") : t("저장")}
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>

      {drawings.length > 0 && (
        <section className="mt-10">
          <h2 className="mb-3 text-sm font-semibold text-[var(--muted)]">{t("AI로 만든 다른 캐릭터 그림")}</h2>
          <PictureGrid items={drawings} />
        </section>
      )}

      <section className="mt-10">
        <h2 className="mb-3 text-sm font-semibold text-[var(--muted)]">
          {t("이 캐릭터가 나온 작품")}
        </h2>
        {generations.length === 0 ? (
          <EmptyState>{t("아직 생성한 이미지가 없어요.")}</EmptyState>
        ) : (
          <PictureGrid items={generations} />
        )}
      </section>
      {confirmDialog}
    </main>
  );
}

function PictureGrid({ items }: { items: GenerationWithUrl[] }) {
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">
      {items.map((g) => (
        <div
          key={g.id}
          className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)]"
        >
          <ResultThumb
            id={g.id}
            thumbUrl={g.thumb_url}
            resultUrl={g.result_url}
            alt="generation"
            className="block aspect-square w-full object-cover"
          />
          <div className="flex items-center justify-between px-3 py-2 text-xs text-[var(--muted)]">
            <span>{g.provider}</span>
            <span>{new Date(g.created_at).toLocaleString()}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

function Meta({
  label,
  value,
  className,
}: {
  label: string;
  value: string;
  className?: string;
}) {
  const t = useT();
  return (
    <div className={className}>
      <dt className="text-[10px] uppercase text-[var(--muted)]">
        {t(label)}
      </dt>
      <dd className="text-sm">{value}</dd>
    </div>
  );
}
