"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

/** Refunds the suggested amount (editable) with a reason; asks once before calling PayApp. */
export function RefundButton({ orderId, amount, suggested, detail }: { orderId: string; amount: number; suggested: number; detail: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(suggested > 0 ? String(suggested) : "");
  const [memo, setMemo] = useState("고객 요청 환불");
  const [busy, setBusy] = useState(false);

  async function refund() {
    const refundAmount = Number(value);
    if (!Number.isInteger(refundAmount) || refundAmount <= 0 || refundAmount > amount) { toast.error("환불 금액을 확인해 주세요."); return; }
    setBusy(true);
    const response = await fetch(`/api/admin/payments/${orderId}/refund`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ amount: refundAmount, memo }) });
    const body = await response.json().catch(() => ({}));
    setBusy(false);
    if (!response.ok) { toast.error(body.error ?? "환불하지 못했어요."); return; }
    toast.success(`${refundAmount.toLocaleString("ko-KR")}원 환불을 요청했어요. ${body.note ?? ""}`);
    setOpen(false);
    router.refresh();
  }

  if (!open) return <div className="space-y-1"><Button size="sm" variant="secondary" onClick={() => setOpen(true)}>{suggested > 0 ? `환불 ${suggested.toLocaleString("ko-KR")}원` : "환불 금액 입력"}</Button><p className="text-[11px] text-[var(--muted)]">{detail}</p></div>;
  return (
    <div className="w-56 space-y-2">
      <label className="block text-xs">금액 (최대 {amount.toLocaleString("ko-KR")}원)
        <input value={value} onChange={(event) => setValue(event.target.value.replace(/[^0-9]/g, ""))} inputMode="numeric" className="mt-1 block w-full rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-sm" />
      </label>
      <label className="block text-xs">사유
        <input value={memo} maxLength={100} onChange={(event) => setMemo(event.target.value)} className="mt-1 block w-full rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-sm" />
      </label>
      <div className="flex gap-1">
        <Button size="sm" variant="secondary" disabled={busy} onClick={() => setOpen(false)}>취소</Button>
        <Button size="sm" disabled={busy || !memo.trim()} onClick={() => void refund()}>{busy ? "요청 중…" : "환불 실행"}</Button>
      </div>
    </div>
  );
}
