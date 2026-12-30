"use client";

import { useT } from "@/lib/i18n/client";
import { useCallback, useEffect, useRef, useState } from "react";
import { RefreshCw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ULTIMATE_PRESET_GROUPS } from "@/lib/pose/ultimate-rig-presets";
import { parseTags, SCOPE_LABELS, VISIBILITIES, VISIBILITY_LABELS, type SavedScene, type Visibility } from "@/lib/pose/saved-scenes";
import type { GalleryItem, PoseCollection } from "@/lib/data/queries";
import { ResultThumb } from "@/components/result-thumb";
import { FRIENDLY } from "@/lib/ui/friendly-error";
import { choice } from "@/lib/ui/selected";
import { ChoiceButton } from "@/components/ui/choice-button";

export type SaveSceneRequest = {
  name: string;
  scope: SavedScene["scope"];
  tags: string[];
  /** Only for the whole scene. */
  include: { characters: boolean; settings: boolean };
  thumbDataUrl: string | null;
  collectionId: string | null;
  newCollection: string | null;
  visibility: Visibility;
  resultGenerationId: string | null;
  /** 원작자 설명 (optional), shown in the feed's author window. */
  description: string | null;
};

const VISIBILITY_HINTS: Record<Visibility, string> = {
  private: "나만 볼 수 있어요.",
  composition: "홈 피드에 자세와 구도만 보여요. 캐릭터와 그림은 공개되지 않아요.",
  with_image: "구도와 함께, 이 구도로 만든 내 그림 한 장을 보여 줘요.",
};
const NEW_COLLECTION = "__new__";

const SUGGESTED_TAGS = [...ULTIMATE_PRESET_GROUPS, "2인"];

/**
 * 자세 저장 window (S03-c, W14-W17). Signed in, a save goes to the account
 * with a canvas thumbnail (re-shoot), a collection and one of three
 * visibilities; visitors save to this browser, private only.
 */
export function SaveSceneDialog({ initialScope, canSaveFigure, defaultName, inAccount, collections, results, captureThumb, onSave, onClose }: {
  initialScope: SavedScene["scope"];
  /** False when no new-model figure is selected. */
  canSaveFigure: boolean;
  defaultName: string;
  /** Signed in: account save with thumbnail, collection and visibility. */
  inAccount: boolean;
  collections: PoseCollection[];
  /** My finished pictures, for "결과 그림과 함께 공개". */
  results: GalleryItem[];
  captureThumb: () => Promise<string | null>;
  /** Resolves to an error message, or null on success. */
  onSave: (request: SaveSceneRequest) => Promise<string | null>;
  onClose: () => void;
}) {
  const t = useT();
  const [name, setName] = useState(defaultName);
  const [scope, setScope] = useState<SavedScene["scope"]>(initialScope === "figure" && !canSaveFigure ? "scene" : initialScope);
  const [tagText, setTagText] = useState("");
  const [include, setInclude] = useState({ characters: true, settings: true });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [thumb, setThumb] = useState<string | null>(null);
  const [collection, setCollection] = useState("");
  const [newCollection, setNewCollection] = useState("");
  const [visibility, setVisibility] = useState<Visibility>("private");
  const [resultId, setResultId] = useState<string | null>(null);
  const [description, setDescription] = useState("");
  const nameInput = useRef<HTMLInputElement>(null);

  const shoot = useCallback(() => { void captureThumb().then(setThumb); }, [captureThumb]);
  useEffect(() => { if (inAccount) shoot(); }, [inAccount, shoot]);

  useEffect(() => {
    nameInput.current?.select();
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const tags = parseTags(tagText);
  function toggleTag(tag: string) {
    setTagText((tags.includes(tag) ? tags.filter((item) => item !== tag) : [...tags, tag]).join(", "));
  }
  async function submit() {
    const trimmed = name.trim();
    if (!trimmed) { setError(FRIENDLY.nameRequired); return; }
    if (collection === NEW_COLLECTION && !newCollection.trim()) { setError(FRIENDLY.collectionNameRequired); return; }
    if (visibility === "with_image" && !resultId) { setError(FRIENDLY.resultRequired); return; }
    setBusy(true);
    setError("");
    const failure = await onSave({
      name: trimmed.slice(0, 40), scope, tags, include,
      thumbDataUrl: inAccount ? thumb : null,
      collectionId: collection && collection !== NEW_COLLECTION ? collection : null,
      newCollection: collection === NEW_COLLECTION ? newCollection.trim().slice(0, 40) : null,
      visibility: inAccount ? visibility : "private",
      resultGenerationId: visibility === "with_image" ? resultId : null,
      description: inAccount ? description.trim().slice(0, 300) || null : null,
    });
    setBusy(false);
    if (failure) setError(failure);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--backdrop)] p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <form role="dialog" aria-modal="true" aria-labelledby="save-scene-title" onSubmit={(event) => { event.preventDefault(); void submit(); }}
        className="relative max-h-[92dvh] w-full max-w-md space-y-4 overflow-y-auto rounded-xl bg-[var(--background)] p-5 shadow-xl">
        <Button variant="ghost" size="icon" type="button" onClick={onClose} aria-label={t("닫기")} className="absolute right-3 top-3 text-[var(--muted)]"><X size={18} /></Button>
        <h2 id="save-scene-title" className="text-base font-semibold">{t("자세 저장")}</h2>

        {inAccount && (
          <div className="flex items-center gap-3">
            <span className="flex h-20 w-28 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[var(--surface-2)]">
              {/* eslint-disable-next-line @next/next/no-img-element -- local capture */}
              {thumb ? <img src={thumb} alt={t("저장할 썸네일")} className="h-full w-full object-cover" /> : <span className="text-[10px] text-[var(--muted)]">{t("썸네일 없음")}</span>}
            </span>
            <div className="space-y-1 text-[11px] text-[var(--muted)]">
              <p>{t("지금 캔버스 화면이 썸네일로 저장돼요.")}</p>
              <Button variant="secondary" size="sm" type="button" onClick={shoot} className="gap-1 px-2 [&_svg]:size-3"><RefreshCw size={12} /> {t("다시 찍기")}</Button>
            </div>
          </div>
        )}

        <label className="block space-y-1 text-xs font-medium">
          {t("이름")}
          <input ref={nameInput} value={name} maxLength={40} onChange={(event) => setName(event.target.value)}
            className="block w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm font-normal outline-none focus:border-[var(--accent)]" />
        </label>

        <fieldset className="space-y-1">
          <legend className="mb-1 text-xs font-medium">{t("저장 범위")}</legend>
          <div className="grid grid-cols-3 gap-1">
            {(Object.keys(SCOPE_LABELS) as SavedScene["scope"][]).map((item) => (
              <label key={item} className={`cursor-pointer rounded-md border px-2 py-2 text-center text-xs transition has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-40 ${choice(scope === item)}`}>
                <input type="radio" name="scope" value={item} checked={scope === item} disabled={item === "figure" && !canSaveFigure} onChange={() => setScope(item)} className="sr-only" />
                {t(SCOPE_LABELS[item])}
              </label>
            ))}
          </div>
          <p className="text-[11px] text-[var(--muted)]">
            {scope === "scene" ? t("모든 인물의 자세와 배치를 저장해요.") : scope === "figure" ? t("선택한 인물의 자세만 저장해요. 다른 인물에게도 적용할 수 있어요.") : t("지금 캔버스의 시점과 렌즈 값만 저장해요.")}
          </p>
        </fieldset>

        {scope === "scene" && (
          <fieldset className="space-y-1 text-xs">
            <legend className="mb-1 font-medium">{t("함께 저장")}</legend>
            {([["characters", t("캐릭터 배정")], ["settings", t("비율·조명·그림 스타일")]] as const).map(([key, label]) => (
              <label key={key} className="flex items-center gap-2">
                <input type="checkbox" checked={include[key]} onChange={(event) => setInclude((current) => ({ ...current, [key]: event.target.checked }))} />
                {t(label)}
              </label>
            ))}
          </fieldset>
        )}

        <div className="space-y-1">
          <label className="block space-y-1 text-xs font-medium">
            {t("태그")} <span className="font-normal text-[var(--muted)]">{t("(쉼표로 구분, 최대 8개)")}</span>
            <input value={tagText} onChange={(event) => setTagText(event.target.value)} placeholder={t("예: 액션, 전투")}
              className="block w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm font-normal outline-none focus:border-[var(--accent)]" />
          </label>
          <div className="flex flex-wrap gap-2">
            {SUGGESTED_TAGS.map((tag) => (
              <ChoiceButton look="chip" selected={tags.includes(tag)} key={tag} type="button" aria-pressed={tags.includes(tag)} onClick={() => toggleTag(tag)}
                >#{t(tag)}</ChoiceButton>
            ))}
          </div>
        </div>

        {inAccount ? (
          <>
            <label className="block space-y-1 text-xs font-medium">
              {t("모음")}
              <select value={collection} onChange={(event) => setCollection(event.target.value)}
                className="block w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm font-normal outline-none focus:border-[var(--accent)]">
                <option value="">{t("모음 없음")}</option>
                {collections.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                <option value={NEW_COLLECTION}>{t("+ 새 모음 만들기")}</option>
              </select>
            </label>
            {collection === NEW_COLLECTION && (
              <input value={newCollection} maxLength={40} onChange={(event) => setNewCollection(event.target.value)} placeholder={t("새 모음 이름 (예: 1화 콘티)")} aria-label={t("새 모음 이름")}
                className="block w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]" />
            )}

            <label className="block space-y-1 text-xs font-medium">
              {t("설명")} <span className="font-normal text-[var(--muted)]">{t("(선택 · 공개하면 홈 피드의 원작자 정보에 보여요)")}</span>
              <textarea value={description} maxLength={300} rows={2} onChange={(event) => setDescription(event.target.value)} placeholder={t("예: 2화 첫 컷, 주인공이 문을 박차고 들어오는 장면")}
                className="block w-full resize-none rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm font-normal outline-none focus:border-[var(--accent)]" />
            </label>

            <fieldset className="space-y-1 text-xs">
              <legend className="mb-1 font-medium">{t("공개 범위")}</legend>
              <div className="grid grid-cols-3 gap-1">
                {VISIBILITIES.map((item) => (
                  <label key={item} className={`cursor-pointer rounded-md border px-2 py-2 text-center text-[11px] transition ${choice(visibility === item)}`}>
                    <input type="radio" name="visibility" value={item} checked={visibility === item} onChange={() => setVisibility(item)} className="sr-only" />
                    {t(VISIBILITY_LABELS[item])}
                  </label>
                ))}
              </div>
              <p className="text-[11px] text-[var(--muted)]">{t(VISIBILITY_HINTS[visibility])}</p>
              {visibility === "with_image" && (results.length ? (
                <ul className="grid max-h-36 grid-cols-4 gap-1 overflow-y-auto" aria-label={t("함께 공개할 그림")}>
                  {results.slice(0, 24).map((item) => (
                    <li key={item.id}>
                      <Button variant="plain" type="button" aria-pressed={resultId === item.id} onClick={() => setResultId(item.id)}
                        className={`block aspect-square w-full overflow-hidden rounded-md ${resultId === item.id ? "ring-2 ring-[var(--accent)]" : "opacity-80 hover:opacity-100"}`}>
                        <ResultThumb id={item.id} thumbUrl={item.thumb_url} resultUrl={item.result_url} alt={t("{0} 그림", item.character_name)} className="h-full w-full object-cover" />
                      </Button>
                    </li>
                  ))}
                </ul>
              ) : <p className="rounded-lg bg-[var(--surface-2)] px-3 py-2 text-[11px] text-[var(--muted)]">{t("아직 완성한 그림이 없어요. 그림을 만든 뒤 함께 공개할 수 있어요.")}</p>)}
            </fieldset>
          </>
        ) : (
          <p className="rounded-lg bg-[var(--surface-2)] px-3 py-2 text-[11px] leading-relaxed text-[var(--muted)]">
            {t("로그인하지 않으면 이 브라우저에만 저장돼요. 로그인하면 계정으로 옮겨지고, 썸네일 · 모음 · 공개 범위를 쓸 수 있어요.")}
          </p>
        )}
        {error && <p role="alert" className="text-xs text-[var(--danger)]">{t(error)}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>{t("취소")}</Button>
          <Button type="submit" disabled={busy}>{busy ? t("저장 중…") : t("저장")}</Button>
        </div>
      </form>
    </div>
  );
}
