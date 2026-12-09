"use client";

import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RESULT_TITLE_MAX, resultTitleSchema } from "@/lib/generation/title";
import { FRIENDLY, serverMessage } from "@/lib/ui/friendly-error";

/** Title of one of my results in 내 작품. Saving an empty field removes it. Mount with `key={id}`. */
export function ResultTitleForm({ id, title, onSaved, className = "space-y-2 text-sm" }: { id: string; title: string | null; onSaved: (title: string | null) => void; className?: string }) {
  const [draft, setDraft] = useState(title ?? "");
  const [saving, setSaving] = useState(false);
  const parsed = resultTitleSchema.safeParse(draft);
  const unchanged = parsed.success && parsed.data === title;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving || !parsed.success || unchanged) return;
    setSaving(true);
    const response = await fetch(`/api/generations/${id}/title`, {
      method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ title: parsed.data }),
    }).catch(() => null);
    const body = await response?.json().catch(() => null);
    setSaving(false);
    if (!response?.ok) { toast.error(serverMessage(response?.status ?? 0, body, FRIENDLY.titleSave)); return; }
    setDraft(parsed.data ?? "");
    onSaved(parsed.data);
    toast.success(parsed.data ? "제목을 저장했어요." : "제목을 지웠어요.");
  }

  return (
    <form onSubmit={submit} className={className}>
      <label htmlFor="result-title" className="block font-semibold">제목</label>
      <div className="flex gap-2">
        <Input
          id="result-title" value={draft} onChange={(event) => setDraft(event.target.value)}
          placeholder="제목을 붙여 보세요" autoComplete="off" aria-invalid={!parsed.success} aria-describedby="result-title-hint"
          className="h-10 min-w-0 rounded-md"
        />
        <Button type="submit" variant="secondary" size="lg" disabled={saving || !parsed.success || unchanged} className="rounded-md px-4">
          {saving ? "저장 중…" : "저장"}
        </Button>
      </div>
      <p id="result-title-hint" className={`text-xs ${parsed.success ? "text-[var(--muted)]" : "text-[var(--danger)]"}`}>
        {parsed.success ? `공개한 작품은 피드에도 이 제목으로 보여요. ${RESULT_TITLE_MAX}자까지 쓸 수 있고, 비우고 저장하면 지워져요.` : FRIENDLY.titleInvalid}
      </p>
    </form>
  );
}
