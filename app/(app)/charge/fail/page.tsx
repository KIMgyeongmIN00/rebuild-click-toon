"use client";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { CircleAlert } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { useT } from "@/lib/i18n/client";

export default function ChargeFailPage() {
  return (
    <Suspense fallback={null}>
      <Fail />
    </Suspense>
  );
}

function Fail() {
  const t = useT();
  const sp = useSearchParams();
  const code = sp.get("code");
  const message = sp.get("message");

  return (
    <main className="mx-auto flex min-h-[60vh] w-full max-w-md flex-col items-start justify-center px-6 py-12 text-left">
      <CircleAlert size={40} className="text-[var(--danger)]" />
      <h1 className="mt-4 text-xl font-semibold">{t("결제가 취소되었어요")}</h1>
      <p className="mt-1 break-keep text-sm text-[var(--muted)]">
        {t(message) || t("결제가 완료되지 않았습니다.")}
        {code ? ` (${code})` : ""}
      </p>
      <ButtonLink href="/pricing" className="mt-6" variant="outline">{t("충전 페이지로")}</ButtonLink>
    </main>
  );
}
