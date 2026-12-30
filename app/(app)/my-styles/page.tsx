"use client";

import { useT } from "@/lib/i18n/client";
import type { Translate } from "@/lib/i18n/translate";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Brush, Plus } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { drawingStylesQuery, sessionQuery } from "@/lib/data/queries";
import { DRAWING_STYLE_MAX } from "@/lib/drawing-styles";
import { FRIENDLY, friendlyMessage } from "@/lib/ui/friendly-error";
import { useHydrated } from "@/lib/ui/use-hydrated";

const day = (t: Translate, iso: string) => new Date(iso).toLocaleDateString(t.tag, { timeZone: "Asia/Seoul" });

/** 내 그림체: every style of the member, with the way to use, change or add one. */
export default function MyStylesPage() {
  const t = useT();
  const hydrated = useHydrated();
  const session = useQuery(sessionQuery);
  const signedIn = !hydrated || session.isPending ? null : !!session.data;
  const styles = useQuery({ ...drawingStylesQuery, enabled: signedIn === true });
  const items = styles.data?.items ?? [];
  const room = !!styles.data?.available && items.length < DRAWING_STYLE_MAX;

  return (
    <main className="mx-auto w-full max-w-6xl px-5 py-10 sm:px-8 sm:py-12">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{t("내 그림체")}</h1>
          <p className="mt-2 break-keep text-sm text-[var(--muted)]">{t("내가 그린 그림을 올리면 선과 색칠 느낌을 따라 그려요. 올린 그림은 나만 볼 수 있어요.")}</p>
        </div>
        {styles.data?.available && <p className="text-sm tabular-nums text-[var(--muted)]">{t("{0}개 중 {1}개 사용 중", DRAWING_STYLE_MAX, items.length)}</p>}
      </div>

      {signedIn === false ? (
        <EmptyState icon={<Brush />} title={t("로그인하면 내 그림체를 만들 수 있어요")} action={<ButtonLink href="/login?next=/my-styles">{t("로그인")}</ButtonLink>}>
          {t("만든 그림체는 포즈 작업실과 캐릭터 만들기에서 골라 써요.")}
        </EmptyState>
      ) : styles.isError ? (
        <EmptyState>{t(friendlyMessage(styles.error, FRIENDLY.drawingStylesLoad))}</EmptyState>
      ) : !styles.data ? (
        <div role="status" aria-label={t("내 그림체를 불러오는 중")} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map((i) => <div key={i} className="h-64 animate-pulse rounded-lg bg-[var(--surface-2)] motion-reduce:animate-none" />)}
        </div>
      ) : !styles.data.available ? (
        <EmptyState icon={<Brush />} title={t("아직 준비하고 있어요")}>{t("곧 내 그림을 올려 그림체를 만들 수 있어요.")}</EmptyState>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((item) => (
            <li key={item.id} className="flex flex-col overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)]">
              <div className="grid h-44 grid-flow-col auto-cols-fr gap-px bg-[var(--surface-2)]">
                {item.images.map((image, i) => image.url
                  // eslint-disable-next-line @next/next/no-img-element -- private picture
                  ? <img key={image.key} src={image.url} alt={t("{0} 그림 {1}", item.name, i + 1)} loading="lazy" className="h-44 w-full object-cover object-top" />
                  : <span key={image.key} className="flex items-center justify-center p-2 text-center text-xs text-[var(--muted)]">{t("그림을 불러오지 못했어요")}</span>)}
              </div>
              <div className="flex flex-1 flex-col gap-3 p-4">
                <div>
                  <h2 className="truncate font-semibold">{item.name}</h2>
                  <p className="mt-1 text-xs text-[var(--muted)]">{t("그림 {0}장 · {1}", item.images.length, day(t, item.createdAt))}</p>
                </div>
                <div className="mt-auto flex gap-2">
                  <ButtonLink variant="outline" href={`/workshop?drawingStyle=${item.id}`} className="h-10 min-w-0 flex-1">{t("포즈 작업실에서 쓰기")}</ButtonLink>
                  <ButtonLink variant="ghost" href={`/my-styles/${item.id}`} aria-label={t("{0} 관리", item.name)} className="h-10 shrink-0">{t("관리")}</ButtonLink>
                </div>
              </div>
            </li>
          ))}
          {room && (
            <li>
              <Link href="/my-styles/new" className="flex h-full min-h-44 flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-[var(--border)] p-6 text-center transition hover:border-[var(--accent)]">
                <Plus aria-hidden="true" className="text-[var(--accent)]" />
                <span className="font-semibold">{t("새 그림체")}</span>
                <span className="break-keep text-xs text-[var(--muted)]">{t("내 그림 1~3장이면 돼요")}</span>
              </Link>
            </li>
          )}
        </ul>
      )}
    </main>
  );
}
