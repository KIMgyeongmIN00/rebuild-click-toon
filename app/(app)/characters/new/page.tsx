"use client";
import { useT } from "@/lib/i18n/client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, LogIn, Upload } from "lucide-react";
import { quotaQuery, sessionQuery } from "@/lib/data/queries";
import { useHydrated } from "@/lib/ui/use-hydrated";
import { track } from "@/lib/analytics/browser";
import { EXAMPLE_CHARACTERS } from "@/lib/characters/examples";
import { Button, ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { CreateFunnel, readDraft } from "@/components/characters/create-funnel";
import { ImportFunnel, readViewsJob } from "@/components/characters/import-funnel";

type Mode = "create" | "import";

export default function NewCharacterPage() {
  const t = useT();
  const hydrated = useHydrated();
  const session = useQuery(sessionQuery);
  const quota = useQuery(quotaQuery).data;
  const [chosen, setChosen] = useState<Mode | "start" | null>(null);
  const signedIn = !!session.data;
  // Come back to what was left: a drawn side and back first, then unfinished answers.
  const mode = chosen ?? (!hydrated ? null : signedIn && readViewsJob() ? "import" : Object.keys(readDraft().creation).length ? "create" : "start");

  const tracked = useRef<string | null>(null);
  useEffect(() => {
    if (!mode || mode === "start" || tracked.current === mode) return;
    tracked.current = mode;
    track("character_creation_started", { mode: mode === "import" ? "upload" : "concept" });
  }, [mode]);

  const cost = !quota ? t("생성 1회") : quota.unlimited ? t("무제한") : quota.free > 0 || quota.plan.kind === "free" ? t("무료 생성 1회") : t("{0}크레딧", quota.conceptCost);
  const back = () => setChosen("start");

  return (
    <main className={`mx-auto w-full px-5 py-8 ${mode === "create" ? "max-w-5xl" : "max-w-4xl"}`}>
      {!mode || session.isPending ? <p className="py-12 text-center text-sm text-[var(--muted)]">{t("불러오는 중이에요.")}</p>
        : <>{mode !== "start" && <Path label={mode === "create" ? t("새로 만들기") : t("캐릭터 가져오기")} onStart={back} />}{mode === "start" ? <Start onChoose={setChosen} />
          : mode === "create" ? <CreateFunnel signedIn={signedIn} cost={cost} onBack={back} />
            : signedIn ? <ImportFunnel cost={cost} onBack={back} /> : (
              <EmptyState icon={<Upload />} title={t("그림을 올리려면 로그인해 주세요")}
                action={<div className="flex gap-2"><Button type="button" variant="outline" onClick={back}>{t("이전")}</Button><ButtonLink href="/login?next=/characters/new"><LogIn /> {t("로그인")}</ButtonLink></div>}>
                {t("올린 그림은 내 캐릭터에만 쓰고 공개하지 않아요.")}
              </EmptyState>
            )}</>}
    </main>
  );
}

function Path({ label, onStart }: { label: string; onStart: () => void }) {
  const t = useT();
  return (
    <nav aria-label={t("현재 위치")} className="mb-3 flex flex-wrap items-center gap-2 text-xs text-[var(--muted)]">
      <Link href="/characters" className="hover:underline">{t("캐릭터 모음")}</Link><span aria-hidden="true">›</span>
      <Button type="button" variant="link" size="text" className="text-xs font-normal" onClick={onStart}>{t("새 캐릭터")}</Button><span aria-hidden="true">›</span>
      <span aria-current="page">{t(label)}</span>
    </nav>
  );
}

function Start({ onChoose }: { onChoose: (mode: Mode) => void }) {
  const t = useT();
  const picture = (src: string, className = "") => (
    // eslint-disable-next-line @next/next/no-img-element -- static example image
    <img src={src} alt="" className={`h-full min-w-0 flex-1 object-cover object-top ${className}`} />
  );
  const card = "flex flex-col gap-4 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4";
  const frame = "flex h-48 items-center gap-2 overflow-hidden rounded-md bg-[var(--surface-2)]";
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">{t("새 캐릭터를 어떻게 만들까요?")}</h1>
      <p className="mt-2 text-sm text-[var(--muted)]">{t("어느 쪽이든 만든 뒤 포즈 작업실에서 바로 쓸 수 있어요.")}</p>
      <div className="mt-6 grid gap-4 md:grid-cols-2">
        <section className={card} aria-labelledby="start-create">
          <div className={frame}>{EXAMPLE_CHARACTERS.slice(0, 3).map(({ id, image }) => <span key={id} className="contents">{picture(image)}</span>)}</div>
          <div className="flex-1"><h2 id="start-create" className="font-semibold">{t("새로 만들기")}</h2><p className="mt-1 text-sm text-[var(--muted)]">{t("그림이 없어도 돼요. 하나씩 골라서 만들어요.")}</p></div>
          <Button type="button" size="lg" onClick={() => onChoose("create")}>{t("고르기 시작")}</Button>
        </section>
        <section className={card} aria-labelledby="start-import">
          <div className={frame}>{picture(EXAMPLE_CHARACTERS[0].image)}<ArrowRight size={20} aria-hidden="true" className="shrink-0 text-[var(--accent)]" />{picture("/ex-feed/action-haru.jpg")}</div>
          <div className="flex-1"><h2 id="start-import" className="font-semibold">{t("캐릭터 가져오기")}</h2><p className="mt-1 text-sm text-[var(--muted)]">{t("이미 그린 캐릭터가 있어요. 앞·옆·뒤 그림을 올려요.")}</p></div>
          <Button type="button" size="lg" variant="outline" onClick={() => onChoose("import")}>{t("그림 올리기")}</Button>
        </section>
      </div>
    </>
  );
}
