"use client";

import { useT } from "@/lib/i18n/client";
import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { CreditCard, LogIn, Plus, Wand2, X } from "lucide-react";
import { Button, ButtonLink } from "@/components/ui/button";
import { ChoiceButton } from "@/components/ui/choice-button";
import { charactersQuery, quotaQuery, sessionQuery } from "@/lib/data/queries";
import { currentStyleOf, PAINT_STYLES, TONES } from "@/lib/pose/paint-styles";
import { generationsLeft, returnHours } from "@/lib/quota";
import { leaveQuickMake } from "@/lib/local/quick-make";
import { useDialogFocus } from "@/lib/ui/use-dialog-focus";
import { useHydrated } from "@/lib/ui/use-hydrated";
import { DEFAULT_POSE } from "@/types/pose";
import type { CharacterWithUrls } from "@/types/character";
import type { ResultSettings } from "@/lib/feed/types";

export type SourceWork = {
  title: string;
  image: string | null;
  figureCount: number;
  settings: ResultSettings | null;
  prompt: string | null;
  promptHidden: boolean;
  /** Opens the workshop with every setting, without generating. */
  workshopHref: string;
  /** This window again, after logging in. */
  returnPath: string;
};

/** "카일로", "하린으로": the particle after a name; names outside Hangul take "로". */
function withRo(name: string) {
  const code = name.charCodeAt(name.length - 1) - 0xac00;
  const final = code >= 0 && code <= 11171 ? code % 28 : 0;
  return `${name}${final === 0 || final === 8 ? "로" : "으로"}`;
}

const pictureOf = (character: CharacterWithUrls) => character.thumb_url ?? character.ref_url;

const BACKGROUNDS = { auto: "자동 배경", white: "흰색 단일 배경", transparent: "투명 배경" } as const;

function Setting({ label, children }: { label: string; children: React.ReactNode }) {
  const t = useT();
  return <div className="flex items-start justify-between gap-3 py-2 text-sm"><dt className="shrink-0 text-[var(--muted)]">{t(label)}</dt><dd className="min-w-0 text-right">{children}</dd></div>;
}

/**
 * "이 구도로 만들기" (개선 6): what is brought from the work, my character in it, and one button that
 * makes the picture. Characters I made or saved can be used; the work's own character is only there once I saved it.
 * `work` null: still loading. A sheet from the bottom on phones, centred on wide screens.
 */
export function MakeFromWork({ work, missing, onClose }: { work: SourceWork | null; missing: boolean; onClose: () => void }) {
  const t = useT();
  const router = useRouter();
  const headingId = useId();
  const root = useRef<HTMLDivElement>(null);
  useDialogFocus(root, true);
  const hydrated = useHydrated();
  const session = useQuery(sessionQuery);
  const signedIn = !hydrated || session.isPending ? null : !!session.data;
  const characters = useQuery({ ...charactersQuery, enabled: signedIn === true }).data?.filter((character) => !character.pending) ?? null;
  const quota = useQuery({ ...quotaQuery, enabled: signedIn === true }).data ?? null;
  const left = quota ? generationsLeft(quota) : null;
  const [picked, setPicked] = useState<Record<number, string>>({});
  const [choosing, setChoosing] = useState<number | null>(null);
  const [instruction, setInstruction] = useState(true);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    // The detail window behind listens for the same keys.
    const onKey = (event: KeyboardEvent) => {
      if (!["Escape", "ArrowLeft", "ArrowRight"].includes(event.key)) return;
      event.stopPropagation();
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const slots = Array.from({ length: Math.min(work?.figureCount ?? 0, 2) }, (_, index) => {
    const character = characters?.find((item) => item.id === picked[index]) ?? characters?.[index] ?? characters?.[0] ?? null;
    return { index, character, label: (work?.figureCount ?? 0) > 1 ? t("캐릭터 {0}", index + 1) : t("캐릭터") };
  });
  const names = [...new Set(slots.flatMap((slot) => slot.character ? [slot.character.name] : []))].join("·");
  const style = work?.settings?.style ? currentStyleOf(work.settings.style, work.settings.renderMode ?? undefined) : DEFAULT_POSE.style;
  const paint = style ? PAINT_STYLES[style] : null;

  function make() {
    if (!work || leaving || slots.some((slot) => !slot.character)) return;
    setLeaving(true);
    const left = leaveQuickMake({ characterIds: slots.map((slot) => slot.character!.id), instruction: instruction && !!work.prompt });
    // Storage blocked: the workshop opens with the settings and the member presses the button there.
    router.push(left ? `${work.workshopHref}&make=1` : work.workshopHref);
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-[var(--backdrop)] sm:items-center sm:p-6" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div ref={root} role="dialog" aria-modal="true" aria-labelledby={headingId} className="flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-t-xl bg-[var(--background)] shadow-2xl sm:rounded-xl">
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--border)] py-3 pl-5 pr-3">
          <h2 id={headingId} className="text-base font-semibold">{t("이 구도로 만들기")}</h2>
          <Button variant="ghost" size="icon" type="button" onClick={onClose} aria-label={t("닫기")} className="text-[var(--muted)]"><X size={18} aria-hidden="true" /></Button>
        </div>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-5">
          {missing ? <p className="py-8 text-center text-sm text-[var(--muted)]">{t("볼 수 없는 그림이에요.")}</p>
            : !work ? <div role="status" aria-label={t("작품을 불러오는 중")} className="h-64 animate-pulse rounded-lg bg-[var(--surface-2)] motion-reduce:animate-none" />
            : <>
              {work.image && (
                <figure className="space-y-2">
                  {/* eslint-disable-next-line @next/next/no-img-element -- public work picture */}
                  <img src={work.image} alt={work.title} draggable={false} className="max-h-56 w-full rounded-lg bg-[var(--surface-2)] object-contain" />
                  <figcaption className="truncate text-xs text-[var(--muted)]">{t("원본 · {0}", work.title)}</figcaption>
                </figure>
              )}
              {signedIn && slots.map(({ index, character, label }) => (
                <section key={index} aria-label={t(label)} className="space-y-3 rounded-lg border border-[var(--border)] p-3">
                  <div className="flex items-center gap-3">
                    {character && pictureOf(character)
                      // eslint-disable-next-line @next/next/no-img-element -- signed thumbnail
                      ? <img src={pictureOf(character)!} alt="" className="h-12 w-12 shrink-0 rounded-md bg-[var(--surface-2)] object-cover object-top" />
                      : <span aria-hidden="true" className="h-12 w-12 shrink-0 rounded-md bg-[var(--surface-2)]" />}
                    <div className="min-w-0 flex-1">
                      <p className="text-xs text-[var(--muted)]">{t(label)}</p>
                      <p className="truncate text-sm font-semibold">{character?.name ?? (characters ? t("아직 캐릭터가 없어요") : t("불러오는 중…"))}</p>
                      {character?.shared && <p className="truncate text-xs text-[var(--muted)]">{t("원작 {0}", character.shared.maker?.name ?? t("클릭툰 작가"))}</p>}
                    </div>
                    {characters && characters.length > 1 && (
                      <Button variant="outline" size="sm" type="button" aria-expanded={choosing === index} aria-label={t("{0} 바꾸기", t(label))} onClick={() => setChoosing(choosing === index ? null : index)} className="min-h-10 shrink-0">{t("바꾸기")}</Button>
                    )}
                  </div>
                  {choosing === index && characters && (
                    <div role="radiogroup" aria-label={t("{0} 고르기", t(label))} className="grid max-h-56 grid-cols-4 gap-2 overflow-y-auto p-1">
                      {characters.map((item) => (
                        <ChoiceButton look="card" key={item.id} type="button" role="radio" selected={item.id === character?.id} aria-checked={item.id === character?.id} onClick={() => { setPicked((current) => ({ ...current, [index]: item.id })); setChoosing(null); }} className="min-w-0 flex-col gap-1 p-1">
                          {pictureOf(item)
                            // eslint-disable-next-line @next/next/no-img-element -- signed thumbnail
                            ? <img src={pictureOf(item)!} alt="" loading="lazy" className="aspect-square w-full rounded object-cover object-top" />
                            : <span aria-hidden="true" className="aspect-square w-full rounded bg-[var(--surface-2)]" />}
                          <span className="block w-full truncate text-center text-xs">{item.name}</span>
                        </ChoiceButton>
                      ))}
                    </div>
                  )}
                </section>
              ))}
              <section aria-label={t("원본에서 가져오는 것")}>
                <h3 className="text-xs font-semibold text-[var(--muted)]">{t("원본에서 가져오는 것")}</h3>
                <dl className="divide-y divide-[var(--border)]">
                  <Setting label={t("자세 · 카메라")}>{t("원본과 같아요")}</Setting>
                  {paint && <Setting label={t("색칠 방식")}>{t(TONES[paint.tone].label)}</Setting>}
                  {paint && <Setting label={t("그림체")}>{t(paint.label)}</Setting>}
                  <Setting label={t("배경")}>{t(BACKGROUNDS[work.settings?.background ?? "auto"])}</Setting>
                  {work.promptHidden && <Setting label={t("추가 지시")}>{t("작가가 공개하지 않았어요")}</Setting>}
                </dl>
                {work.settings?.ownStyle && <p className="pb-2 text-xs text-[var(--muted)]">{t("작가가 올린 그림체로 그린 작품이에요. 그 그림체는 작가만 쓸 수 있어서 기본 그림체로 그려요.")}</p>}
                {work.prompt && (
                  <div className="space-y-2 border-t border-[var(--border)] pt-2">
                    <label className="flex min-h-10 cursor-pointer items-center justify-between gap-3 text-sm">
                      <span className="text-[var(--muted)]">{t("추가 지시도 쓰기")}</span>
                      <input type="checkbox" checked={instruction} onChange={(event) => setInstruction(event.target.checked)} className="h-5 w-5 accent-[var(--accent)]" />
                    </label>
                    <p className={`max-h-28 overflow-y-auto whitespace-pre-wrap break-words rounded-lg bg-[var(--surface-2)] p-3 text-sm ${instruction ? "" : "text-[var(--muted)] line-through"}`}>{work.prompt}</p>
                  </div>
                )}
              </section>
            </>}
        </div>
        {work && !missing && (
          <div className="shrink-0 space-y-2 border-t border-[var(--border)] px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 text-center">
            {signedIn === false ? (
              <ButtonLink size="lg" href={`/login?next=${encodeURIComponent(work.returnPath)}`} className="w-full"><LogIn size={15} aria-hidden="true" /> {t("로그인하고 만들기")}</ButtonLink>
            ) : characters && !characters.length ? (
              <ButtonLink size="lg" href="/characters/new" className="w-full"><Plus size={15} aria-hidden="true" /> {t("내 캐릭터 만들기")}</ButtonLink>
            ) : quota && left === 0 ? <>
              <p role="status" className="text-sm">{t("남은 생성 횟수가 없어요. 무료 생성은 쓴 뒤 {0}시간이 지나면 1회씩 돌아와요.", returnHours(quota))}</p>
              <ButtonLink size="lg" href="/pricing" className="w-full"><CreditCard size={15} aria-hidden="true" /> {t("이용권 보기")}</ButtonLink>
            </> : <>
              <Button size="lg" type="button" onClick={make} disabled={!names || leaving} className="w-full">
                <Wand2 size={15} aria-hidden="true" /> <span className="truncate">{leaving ? t("여는 중…") : Object.keys(picked).length && names ? t.locale === "ko" ? `${withRo(names)} 만들기` : t("{0} 캐릭터로 만들기", names) : t("이대로 만들기")}</span>
              </Button>
              {quota && left !== null && <p className="text-xs text-[var(--muted)]">{t("누르면 바로 생성하고 1회를 써요 · 남은 생성 {0}회", left)}</p>}
            </>}
            <Link href={work.workshopHref} className="inline-flex min-h-10 items-center text-xs text-[var(--muted)] underline-offset-2 hover:underline">{t("작업실에서 고쳐서 만들기")}</Link>
          </div>
        )}
      </div>
    </div>
  );
}
