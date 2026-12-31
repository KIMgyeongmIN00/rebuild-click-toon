"use client";

import { useT } from "@/lib/i18n/client";
import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { signOutHere } from "@/lib/supabase/tab-session";
import { FRIENDLY, serverMessage } from "@/lib/ui/friendly-error";

/** 회원 탈퇴: explains what is deleted and kept, then asks for "탈퇴" typed in. */
export function DeleteAccount() {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState("");
  const [activePass, setActivePass] = useState(false);
  const [acceptLoss, setAcceptLoss] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setBusy(true);
    setError(null);
    const response = await fetch("/api/account/delete", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ confirm, ...(activePass ? { acceptLoss } : {}) }) });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      setBusy(false);
      if (body.code === "ACTIVE_PASS") setActivePass(true);
      setError(serverMessage(response.status, body, FRIENDLY.accountDelete));
      return;
    }
    await signOutHere().catch(() => undefined);
    window.location.replace("/?deleted=1");
  }

  if (!open) return <Button variant="link" size="text" type="button" onClick={() => setOpen(true)} className="underline hover:text-[var(--danger)]">{t("회원 탈퇴")}</Button>;
  return (
    <section aria-labelledby="delete-title" className="space-y-3 rounded-lg border border-[var(--danger)]/30 bg-[var(--danger)]/5 p-4 text-sm">
      <h3 id="delete-title" className="font-semibold">{t("회원 탈퇴")}</h3>
      <ul className="space-y-1 text-xs leading-relaxed text-[var(--muted)]">
        <li>{t("· 탈퇴하면 계정과 저장한 작품 정보가 삭제돼요. 이미지 파일은 순차적으로 정리되며 복구할 수 없어요.")}</li>
        <li>{t("· 남은 무료 · 유료 크레딧과 이용 중인 이용권은 사라져요. 환불을 원하면 탈퇴 전에")} <Link href="/policy/refund" className="underline">{t("환불 정책")}</Link>{t("에 따라 요청해 주세요.")}</li>
        <li>{t("· 닉네임, 회원 번호와 크레딧 사용 · 생성 기록은 부정 이용 방지, 문의 확인과 이용 분석을 위해 1년간 분리해 보관해요. 이메일, 이미지와 요청 문장은 남기지 않아요.")}</li>
        <li>{t("· 공유한 캐릭터가 다른 작가의 작품에 쓰였다면 그 캐릭터의 원본 그림과 설정은 남아요. 다른 사람에게는 보이지 않아요.")}</li>
        <li>{t("· 결제 기록은 전자상거래법에 따라 5년간 계정과 분리해 보관한 뒤 파기해요.")}</li>
      </ul>
      {activePass && (
        <label className="flex items-start gap-2 text-xs">
          <input type="checkbox" checked={acceptLoss} onChange={(event) => setAcceptLoss(event.target.checked)} />
          <span>{t("이용 중인 이용권과 남은 크레딧이 사라지는 것을 확인했어요.")}</span>
        </label>
      )}
      <label className="block text-xs">{t("계속하려면")} <b>탈퇴</b>{t("라고 입력해 주세요.")}
        <input value={confirm} onChange={(event) => setConfirm(event.target.value)} className="mt-1 block w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm" />
      </label>
      {error && <p role="alert" className="text-xs text-[var(--danger)]">{t(error)}</p>}
      <div className="flex gap-2">
        <Button variant="secondary" disabled={busy} onClick={() => { setOpen(false); setConfirm(""); setError(null); }}>{t("취소")}</Button>
        <Button variant="danger" disabled={busy || confirm.trim() !== "탈퇴" || (activePass && !acceptLoss)} onClick={() => void remove()}>{busy ? t("탈퇴하는 중…") : t("탈퇴하기")}</Button>
      </div>
    </section>
  );
}
