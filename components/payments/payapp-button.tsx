"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

type PayAppSdk = {
  setDefault: (key: string, value: string) => PayAppSdk;
  setParam: (key: string, value: string) => PayAppSdk;
  setTarget?: (target: string) => PayAppSdk;
  call?: () => void;
  payrequest?: () => void;
};
declare global { interface Window { PayApp?: PayAppSdk } }

function loadScript(src: string): Promise<PayAppSdk> {
  if (window.PayApp) return Promise.resolve(window.PayApp);
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.onload = () => window.PayApp ? resolve(window.PayApp) : reject(new Error("PayApp not loaded"));
    script.onerror = () => reject(new Error("PayApp script failed"));
    document.head.appendChild(script);
  });
}

/**
 * Buys a one-month plan pass with PayApp. The server creates the order and the
 * parameters (price from its own catalog); this only opens PayApp's payment page
 * in the same tab, which returns to /charge/success when the buyer is done.
 */
export function PayAppButton({ planId, label, signedIn }: { planId: string; label: string; signedIn: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function pay() {
    if (!signedIn) { router.push("/login?next=/charge"); return; }
    setBusy(true);
    try {
      const response = await fetch("/api/payments/payapp/orders", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ planId }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) { toast.error(body.error ?? "결제를 시작하지 못했어요."); setBusy(false); return; }
      const sdk = await loadScript(body.script);
      sdk.setDefault("userid", body.params.userid).setDefault("shopname", body.params.shopname);
      for (const [key, value] of Object.entries(body.params as Record<string, string>)) {
        if (key !== "userid" && key !== "shopname") sdk.setParam(key, value);
      }
      sdk.setTarget?.("_self");
      if (sdk.call) sdk.call(); else sdk.payrequest?.();
    } catch {
      toast.error("결제창을 열지 못했어요. 잠시 후 다시 시도해 주세요.");
      setBusy(false);
    }
  }

  return <Button className="w-full" disabled={busy} onClick={() => void pay()}>{busy ? "결제창 여는 중…" : label}</Button>;
}
