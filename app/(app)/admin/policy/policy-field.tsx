"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import type { PolicyField } from "./fields";

const number = (value: number) => value.toLocaleString("ko-KR");

/** One value with its own save button, so each change is confirmed and logged by itself. */
export function PolicyFieldRow({ field, current }: { field: PolicyField; current: number }) {
  const router = useRouter();
  const { confirm, dialog } = useConfirm();
  const [text, setText] = useState(String(current));
  const [busy, setBusy] = useState(false);
  const changed = text !== "" && Number(text) !== current;

  async function save() {
    const to = Number(text);
    if (!await confirm({
      title: `${field.label}: ${number(current)} → ${number(to)}${field.unit}`,
      description: field.legal ? "약관이나 환불 정책에도 적힌 숫자예요. 공지와 문서 수정을 마친 뒤에 바꿔 주세요. 저장하면 바로 적용돼요." : "저장하면 바로 적용돼요.",
      confirmLabel: "저장하기",
    })) return;
    setBusy(true);
    try {
      const response = await fetch("/api/admin/policy", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: field.key, from: current, to }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) { toast.error(body.error ?? "저장하지 못했어요."); return; }
      toast.success("저장했어요. 비회원 화면에는 1분 안에 반영돼요.");
      router.refresh();
    } catch {
      toast.error("연결하지 못했어요. 저장됐는지 새로고침해서 확인해 주세요.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
    <form className="flex flex-wrap items-center gap-2 py-3" onSubmit={(event) => { event.preventDefault(); if (changed && !busy) void save(); }}>
      <label htmlFor={field.key} className="min-w-40 flex-1 text-sm">{field.label}{field.legal && <span className="ms-2 text-xs text-[var(--muted)]">약관 · 환불 정책</span>}</label>
      <div className="flex items-center gap-2">
        <Input id={field.key} value={text} inputMode="numeric" maxLength={8} disabled={busy} onChange={(event) => setText(event.target.value.replace(/[^0-9]/g, ""))} className="w-28 text-right tabular-nums" />
        <span className="w-12 text-xs text-[var(--muted)]">{field.unit}</span>
        <Button type="submit" size="sm" variant={changed ? "default" : "secondary"} disabled={!changed || busy}>{busy ? "저장 중…" : "저장"}</Button>
      </div>
    </form>
    {dialog}
    </div>
  );
}
