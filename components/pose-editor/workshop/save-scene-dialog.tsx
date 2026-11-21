"use client";

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ULTIMATE_PRESET_GROUPS } from "@/lib/pose/ultimate-rig-presets";
import { parseTags, SCOPE_LABELS, type SavedScene } from "@/lib/pose/saved-scenes";

export type SaveSceneRequest = {
  name: string;
  scope: SavedScene["scope"];
  tags: string[];
  /** Only for the whole scene. */
  include: { characters: boolean; camera: boolean; settings: boolean };
};

const SUGGESTED_TAGS = [...ULTIMATE_PRESET_GROUPS, "2인"];

/**
 * 자세 저장 window (S03-c). Saves go to this browser only for now, so they
 * work before login too; public sharing needs the server and is not offered.
 */
export function SaveSceneDialog({ initialScope, canSaveFigure, defaultName, onSave, onClose }: {
  initialScope: SavedScene["scope"];
  /** False when no new-model figure is selected. */
  canSaveFigure: boolean;
  defaultName: string;
  /** Returns an error message, or null on success. */
  onSave: (request: SaveSceneRequest) => string | null;
  onClose: () => void;
}) {
  const [name, setName] = useState(defaultName);
  const [scope, setScope] = useState<SavedScene["scope"]>(initialScope === "figure" && !canSaveFigure ? "scene" : initialScope);
  const [tagText, setTagText] = useState("");
  const [include, setInclude] = useState({ characters: true, camera: true, settings: true });
  const [error, setError] = useState("");
  const nameInput = useRef<HTMLInputElement>(null);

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
  function submit() {
    const trimmed = name.trim();
    if (!trimmed) { setError("이름을 입력해 주세요."); return; }
    const failure = onSave({ name: trimmed.slice(0, 40), scope, tags, include });
    if (failure) setError(failure);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(16,16,20,0.62)] p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <form role="dialog" aria-modal="true" aria-labelledby="save-scene-title" onSubmit={(event) => { event.preventDefault(); submit(); }}
        className="relative w-full max-w-md space-y-4 rounded-2xl bg-[var(--background)] p-5 shadow-xl">
        <button type="button" onClick={onClose} aria-label="닫기" className="absolute right-3 top-3 rounded-md p-1.5 text-[var(--muted)] hover:text-[var(--foreground)]"><X size={18} /></button>
        <h2 id="save-scene-title" className="text-base font-semibold">자세 저장</h2>

        <label className="block space-y-1 text-xs font-medium">
          이름
          <input ref={nameInput} value={name} maxLength={40} onChange={(event) => setName(event.target.value)}
            className="block w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm font-normal outline-none focus:border-[var(--accent)]" />
        </label>

        <fieldset className="space-y-1.5">
          <legend className="mb-1 text-xs font-medium">저장 범위</legend>
          <div className="grid grid-cols-3 gap-1">
            {(Object.keys(SCOPE_LABELS) as SavedScene["scope"][]).map((item) => (
              <label key={item} className={`cursor-pointer rounded-lg px-2 py-2 text-center text-xs transition has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-40 ${scope === item ? "bg-[var(--accent)] text-[var(--accent-fg)]" : "bg-[var(--surface-2)] hover:bg-[var(--accent)]/15"}`}>
                <input type="radio" name="scope" value={item} checked={scope === item} disabled={item === "figure" && !canSaveFigure} onChange={() => setScope(item)} className="sr-only" />
                {SCOPE_LABELS[item]}
              </label>
            ))}
          </div>
          <p className="text-[11px] text-[var(--muted)]">
            {scope === "scene" ? "모든 인물의 자세와 배치를 저장해요." : scope === "figure" ? "선택한 인물의 자세만 저장해요. 다른 인물에게도 적용할 수 있어요." : "지금 보이는 카메라 위치와 렌즈만 저장해요."}
          </p>
        </fieldset>

        {scope === "scene" && (
          <fieldset className="space-y-1.5 text-xs">
            <legend className="mb-1 font-medium">함께 저장</legend>
            {([["characters", "캐릭터 배정"], ["camera", "카메라 각도"], ["settings", "비율·조명·그림 스타일"]] as const).map(([key, label]) => (
              <label key={key} className="flex items-center gap-2">
                <input type="checkbox" checked={include[key]} onChange={(event) => setInclude((current) => ({ ...current, [key]: event.target.checked }))} />
                {label}
              </label>
            ))}
          </fieldset>
        )}

        <div className="space-y-1.5">
          <label className="block space-y-1 text-xs font-medium">
            태그 <span className="font-normal text-[var(--muted)]">(쉼표로 구분, 최대 8개)</span>
            <input value={tagText} onChange={(event) => setTagText(event.target.value)} placeholder="예: 액션, 전투"
              className="block w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm font-normal outline-none focus:border-[var(--accent)]" />
          </label>
          <div className="flex flex-wrap gap-1">
            {SUGGESTED_TAGS.map((tag) => (
              <button key={tag} type="button" aria-pressed={tags.includes(tag)} onClick={() => toggleTag(tag)}
                className={`rounded-full px-2 py-0.5 text-[11px] transition ${tags.includes(tag) ? "bg-[var(--accent)]/15 text-[var(--accent)]" : "bg-[var(--surface-2)] text-[var(--muted)] hover:text-[var(--foreground)]"}`}>#{tag}</button>
            ))}
          </div>
        </div>

        <fieldset className="space-y-1 text-xs">
          <legend className="mb-1 font-medium">공개 범위</legend>
          <label className="flex items-center gap-2"><input type="radio" name="visibility" defaultChecked /> 나만 보기</label>
          <label className="flex items-center gap-2 text-[var(--muted)]"><input type="radio" name="visibility" disabled /> 전체 공개 <span className="text-[10px]">(홈 공유는 준비 중이에요)</span></label>
        </fieldset>

        <p className="rounded-lg bg-[var(--surface-2)] px-3 py-2 text-[11px] leading-relaxed text-[var(--muted)]">
          지금은 이 브라우저에 저장돼요. 로그인하지 않아도 저장할 수 있고, 자세 탭의 ★내 자세에서 다시 불러올 수 있어요.
        </p>
        {error && <p role="alert" className="text-xs text-[var(--danger)]">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>취소</Button>
          <Button type="submit">저장</Button>
        </div>
      </form>
    </div>
  );
}
