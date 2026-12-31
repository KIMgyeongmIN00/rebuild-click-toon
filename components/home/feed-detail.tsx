"use client";

import { useT } from "@/lib/i18n/client";
import type { Translate } from "@/lib/i18n/translate";
import { useCallback, useEffect, useRef, useState } from "react";
import { useDialogFocus } from "@/lib/ui/use-dialog-focus";
import { ArrowLeft, ChevronLeft, ChevronRight, Lock, Repeat2, Wand2, X } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { PoseSilhouette } from "@/components/pose-editor/workshop/pose-silhouette";
import { styleSample } from "@/components/pose-editor/workshop/style-picker";
import { LIGHT_PRESETS } from "@/components/pose-editor/workshop/light-presets";
import { DISTORTIONS } from "@/lib/distortion";
import { PAINT_STYLES, TONES } from "@/lib/pose/paint-styles";
import { EXAMPLE_PICTURES, exampleImage, type ExamplePicture } from "@/lib/home/example-feed";
import { feedDetailQuery } from "@/lib/data/queries";
import type { CastCharacter, FeedDetail, ResultSettings } from "@/lib/feed/types";
import type { SilhouetteFigure } from "@/lib/pose/pose-silhouette";
import type { Figure } from "@/types/pose";
import { AuthorLink } from "@/components/profile/creator-avatar";
import { workTitle, type PublicAuthor } from "@/lib/feed/creator";
import { compositionInfo } from "./composition-info";
import { WorkCast } from "@/components/characters/work-cast";
import { MakeFromWork } from "./make-from-work";
import { Button, ButtonLink } from "@/components/ui/button";
import { ExtraPrompt } from "@/components/extra-prompt";

/** What the detail window shows: a public result or pose by id, or an operator example. */
export type DetailTarget = { kind: "item"; id: string } | { kind: "example"; pictureId: string };

/** /feed/{id}: examples use "ex-<picture id>", everything else the item's uuid. */
export const detailPath = (target: DetailTarget) => `/feed/${target.kind === "example" ? `ex-${target.pictureId}` : target.id}`;
export function targetFromSlug(slug: string): DetailTarget | null {
  if (slug.startsWith("ex-")) return EXAMPLE_PICTURES.some((picture) => picture.id === slug.slice(3)) ? { kind: "example", pictureId: slug.slice(3) } : null;
  return /^[0-9a-f-]{36}$/i.test(slug) ? { kind: "item", id: slug } : null;
}

export const silhouetteOf = (figures: Figure[]): SilhouetteFigure[] =>
  figures.flatMap((figure) => figure.ultimateRigPose ? [{ pose: figure.ultimateRigPose, position: figure.position, rotationY: figure.rotationY }] : []);

/** The owner's title, else "현대 웹툰 · 2인 장면" (lib/feed/creator.ts workTitle). */
export const resultTitle = (t: Translate, settings: ResultSettings, figureCount: number, title?: string | null) =>
  title?.trim() || t(workTitle(settings.style ?? null, figureCount));

function lightLabel(t: Translate, light: NonNullable<ResultSettings["light"]>) {
  const preset = LIGHT_PRESETS.find((item) => item.light.x === light.x && item.light.y === light.y && item.light.intensity === light.intensity);
  const horizontal = light.x < -0.33 ? t("왼쪽") : light.x > 0.33 ? t("오른쪽") : t("가운데");
  const vertical = light.y > 0.33 ? t("위") : light.y < -0.33 ? t("아래") : "";
  return { type: preset ? t(preset.label) : t("직접 조정"), position: vertical ? `${horizontal} ${vertical}` : horizontal };
}

type View = {
  title: string;
  byline: string;
  /** Shared items: the public author (QA-10). Examples have none and show `byline` alone. */
  creator: { value: PublicAuthor | null; fallback: string } | null;
  badge: string | null;
  image: string | null;
  ratio: number | null;
  figures: SilhouetteFigure[];
  createdAt: number | null;
  /** Result and example: the 디렉팅 panel. Pose: the 원작자 정보 panel. */
  directing: { settings: ResultSettings | null; prompt: string | null; promptHidden: boolean } | null;
  author: { creator: { value: PublicAuthor | null; fallback: string }; tags: string[]; scope: string; description: string | null } | null;
  /** Shared characters in the work, and the makers of the ones that are not its author's. */
  characters: CastCharacter[];
  fullHref: string | null;
  compositionHref: string;
};

const SCOPE_LABELS: Record<string, string> = { scene: "장면 전체", figure: "인물 한 명", camera: "카메라 각도" };

function exampleView(t: Translate, picture: ExamplePicture): View | null {
  const info = compositionInfo(picture.key);
  if (!info) return null;
  return {
    title: t(picture.title), byline: t(`${picture.cast.join(" · ")} · ${PAINT_STYLES[picture.style].label}`), creator: null, badge: t("운영 예시"),
    image: exampleImage(picture), ratio: picture.ratio, figures: info.figures, createdAt: null,
    directing: { settings: { style: picture.style, aspect: null, light: null, distortion: null, renderMode: null }, prompt: null, promptHidden: false },
    author: null, characters: [],
    fullHref: `${info.href}&style=${picture.style}`, compositionHref: info.href,
  };
}

function itemView(t: Translate, item: FeedDetail): View {
  // Before migration 0012 there is no author: the old wording, without a link.
  const fallback = item.mine ? t("내 작품") : t("클릭툰 작가");
  const creator = { value: item.author ?? null, fallback };
  if (item.kind === "result") {
    return {
      title: resultTitle(t, item.settings, item.figures.length, item.title), byline: fallback, creator, badge: null,
      image: item.image, ratio: null, figures: silhouetteOf(item.figures), createdAt: item.createdAt,
      directing: { settings: item.settings, prompt: item.extraPrompt, promptHidden: item.promptHidden },
      author: null, characters: item.characters ?? [],
      fullHref: `/workshop?from=${item.id}&mode=full`, compositionHref: `/workshop?from=${item.id}&mode=composition`,
    };
  }
  const figures: SilhouetteFigure[] = item.scope === "figure" ? [{ pose: item.pose }] : item.scope === "scene" ? silhouetteOf(item.figures) : [];
  return {
    title: item.name, byline: fallback, creator, badge: t("자세"),
    image: item.resultUrl ?? item.thumbUrl ?? null, ratio: null, figures, createdAt: item.createdAt,
    directing: null,
    author: { creator, tags: item.tags, scope: SCOPE_LABELS[item.scope] ?? item.scope, description: item.description },
    characters: [], fullHref: null, compositionHref: `/workshop?saved=${item.id}`,
  };
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  const t = useT();
  return (
    <div className="flex items-start justify-between gap-3 py-2 text-sm">
      <dt className="shrink-0 text-[var(--muted)]">{t(label)}</dt>
      <dd className="min-w-0 text-right">{children}</dd>
    </div>
  );
}

function None() {
  const t = useT();
  return <span className="text-[var(--muted)]">{t("기록 없음")}</span>;
}
const NONE = <None />;

function DirectingPanel({ directing }: { directing: NonNullable<View["directing"]> }) {
  const t = useT();
  const { settings } = directing;
  const light = settings?.light ? lightLabel(t, settings.light) : null;
  const distortion = settings?.distortion;
  return <>
    <section aria-labelledby="detail-settings" className="space-y-1">
      <h3 id="detail-settings" className="text-xs font-semibold text-[var(--muted)]">{t("생성 설정")}</h3>
      <dl className="divide-y divide-[var(--border)]">
        <Row label={t("그림 스타일")}>{settings?.ownStyle && settings.style ? t("{0} · 내 그림체", t(TONES[PAINT_STYLES[settings.style].tone].label)) : settings?.style ? (
          <span className="inline-flex items-center gap-2">
            {styleSample(settings.style) && <>
              {/* eslint-disable-next-line @next/next/no-img-element -- static style sample */}
              <img src={styleSample(settings.style)!} alt="" className="h-8 w-10 rounded object-cover object-top" />
            </>}
            {PAINT_STYLES[settings.style].legacy ? t(PAINT_STYLES[settings.style].label) : t(`${TONES[PAINT_STYLES[settings.style].tone].label} · ${PAINT_STYLES[settings.style].label}`)}
          </span>
        ) : NONE}</Row>
        {settings?.background && <Row label={t("배경")}>{settings.background === "white" ? t("흰색 단일 배경") : settings.background === "transparent" ? t("투명 배경") : t("자동 배경")}</Row>}
        <Row label={t("화면 비율")}>{settings?.aspect ?? NONE}</Row>
        <Row label={t("조명")}>{settings?.light && light ? (
          <span className="inline-flex flex-wrap items-center justify-end gap-x-2">
            <span>{t(light.type)}</span>
            <span className="text-[var(--muted)]">{t("{0} · 강도 {1}", t(light.position), settings.light.intensity.toFixed(1))}</span>
            <span className="inline-flex items-center gap-1 text-[var(--muted)]"><span aria-hidden="true" className="h-3 w-3 rounded-full border border-[var(--border)]" style={{ background: settings.light.color }} />{settings.light.color}</span>
          </span>
        ) : NONE}</Row>
        <Row label={t("렌즈 왜곡")}>{distortion ? (
          distortion.type === "none" ? t("없음") : `${DISTORTIONS.find((item) => item.id === distortion.type)?.label ?? distortion.type} · ${Math.round(distortion.strength * 100)}%`
        ) : NONE}</Row>
      </dl>
    </section>
    {directing.promptHidden ? (
      <section aria-labelledby="detail-prompt" className="space-y-2">
        <h3 id="detail-prompt" className="text-xs font-semibold text-[var(--muted)]">{t("추가 지시 (프롬프트)")}</h3>
        <p className="flex items-start gap-2 rounded-lg border border-dashed border-[var(--border)] bg-[var(--surface-2)] p-3 text-sm text-[var(--muted)]">
          <Lock size={15} className=" shrink-0" aria-hidden="true" />
          <span>{t("원작자가 추가 지시를 공개하지 않았어요. 이 그림은")} <b className="font-medium text-[var(--foreground)]">{t("구도만 공개")}</b>{t("로 올라와 있어 그림과 생성 설정만 볼 수 있어요.")}</span>
        </p>
      </section>
    ) : directing.prompt && <ExtraPrompt prompt={directing.prompt} headingClassName="text-xs text-[var(--muted)]" />}
  </>;
}

function AuthorPanel({ author }: { author: NonNullable<View["author"]> }) {
  const t = useT();
  return (
    <section aria-labelledby="detail-author" className="space-y-1">
      <h3 id="detail-author" className="text-xs font-semibold text-[var(--muted)]">{t("원작자 정보")}</h3>
      <dl className="divide-y divide-[var(--border)]">
        <Row label={t("작가")}><AuthorLink author={author.creator.value} fallback={author.creator.fallback} className="max-w-full justify-end" avatarClassName="h-5 w-5" /></Row>
        <Row label={t("저장 범위")}>{t(author.scope)}</Row>
        <Row label={t("상황 태그")}>{author.tags.length ? author.tags.map((tag) => `#${t(tag)}`).join(" ") : <span className="text-[var(--muted)]">{t("없음")}</span>}</Row>
      </dl>
      {author.description && (
        <div className="space-y-1 pt-2">
          <p className="text-xs font-semibold text-[var(--muted)]">{t("원작자 설명")}</p>
          <p className="whitespace-pre-wrap break-words rounded-lg bg-[var(--surface-2)] p-3 text-sm">{author.description}</p>
        </div>
      )}
    </section>
  );
}

/** The "이 구도로 만들기" window for a result or an example, opened from a card or from the detail window. */
export function MakeWindow({ target, onClose }: { target: DetailTarget; onClose: () => void }) {
  const t = useT();
  const picture = target.kind === "example" ? EXAMPLE_PICTURES.find((item) => item.id === target.pictureId) ?? null : null;
  const detail = useQuery({ ...feedDetailQuery(target.kind === "item" ? target.id : ""), enabled: target.kind === "item" });
  const view: View | null = picture ? exampleView(t, picture) : detail.data ? itemView(t, detail.data) : null;
  const work = view?.fullHref ? {
    title: view.title, image: view.image, figureCount: view.figures.length, workshopHref: view.fullHref, returnPath: `${detailPath(target)}?make=1`,
    settings: view.directing?.settings ?? null, prompt: view.directing?.prompt ?? null, promptHidden: view.directing?.promptHidden ?? false,
  } : null;
  return <MakeFromWork work={work} missing={!work && (target.kind === "example" || detail.isError || detail.isSuccess)} onClose={onClose} />;
}

type FeedDetailViewProps = {
  target: DetailTarget;
  /** "modal" sits over the feed; "page" is /feed/{id} opened directly. */
  variant: "modal" | "page";
  onClose: () => void;
  onPrev?: () => void;
  onNext?: () => void;
};

/**
 * The detail window for a feed card (S01-a). Results and examples show the
 * 디렉팅 panel (settings the picture was made with, and the extra instruction
 * unless the author hid it); saved poses show the 원작자 정보 panel. Both use
 * this one layout. Pictures from other people are not offered for download.
 */
export function FeedDetailView({ target, variant, onClose, onPrev, onNext }: FeedDetailViewProps) {
  const t = useT();
  const picture = target.kind === "example" ? EXAMPLE_PICTURES.find((item) => item.id === target.pictureId) ?? null : null;
  const detail = useQuery({ ...feedDetailQuery(target.kind === "item" ? target.id : ""), enabled: target.kind === "item" });
  const view: View | null = picture ? exampleView(t, picture) : detail.data ? itemView(t, detail.data) : null;
  const unavailable = target.kind === "item" ? detail.isSuccess && !detail.data : !view;
  const [copied, setCopied] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const [making, setMaking] = useState(false);
  const closeMaking = useCallback(() => setMaking(false), [setMaking]);
  // Back from logging in: the window opens again.
  useEffect(() => { if (variant === "page" && new URLSearchParams(window.location.search).get("make") === "1") setMaking(true); }, [variant]);
  useDialogFocus(root, variant === "modal" && !making);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLElement && ["INPUT", "TEXTAREA"].includes(event.target.tagName)) return;
      if (event.key === "Escape") onClose();
      else if (event.key === "ArrowLeft" && onPrev) onPrev();
      else if (event.key === "ArrowRight" && onNext) onNext();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, onPrev, onNext]);

  // Phones: one scrolling area (picture and info) with the actions as a fixed row under it.
  // Wide screens: `md:contents` drops that wrapper, so picture | info over actions share the grid.
  const frame = "relative flex w-full max-w-5xl flex-col overflow-hidden bg-[var(--background)] md:grid md:max-h-[92dvh] md:grid-cols-[minmax(0,1fr)_340px] md:grid-rows-[minmax(0,1fr)_auto]";
  const shell = variant === "modal"
    ? `${frame} max-h-[92dvh] rounded-t-xl shadow-2xl sm:rounded-xl`
    : `${frame} mx-auto rounded-lg border border-[var(--border)]`;

  return (
    <div ref={root} role={variant === "modal" ? "dialog" : undefined} aria-modal={variant === "modal" ? true : undefined} aria-label={view ? t("{0} 상세", view.title) : t("그림 상세")} className={shell}
      onMouseDown={(event) => event.stopPropagation()}>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain md:contents">
        <div className="relative flex min-h-[280px] items-center justify-center bg-[var(--stage)] md:row-span-2 md:min-h-[520px]">
          <Button variant="glass" size="icon" type="button" onClick={onClose} aria-label={variant === "modal" ? t("닫기") : t("홈으로")} className="absolute left-3 top-3 z-10"><ArrowLeft size={18} aria-hidden="true" /></Button>
          {onPrev && <Button variant="glass" size="icon" type="button" onClick={onPrev} aria-label={t("이전 그림")} className="absolute left-3 top-1/2 z-10 -translate-y-1/2"><ChevronLeft size={20} aria-hidden="true" /></Button>}
          {onNext && <Button variant="glass" size="icon" type="button" onClick={onNext} aria-label={t("다음 그림")} className="absolute right-3 top-1/2 z-10 -translate-y-1/2"><ChevronRight size={20} aria-hidden="true" /></Button>}
          {view?.image
            // eslint-disable-next-line @next/next/no-img-element -- static example or signed storage URL
            ? <img src={view.image} alt={view.title} draggable={false} onContextMenu={(event) => event.preventDefault()} className="max-h-[60dvh] w-full select-none object-contain md:max-h-[86dvh]" />
            : view ? <PoseSilhouette figures={view.figures} className="h-64 w-64 text-[var(--surface-2)]" />
            : !unavailable && <div className="h-64 w-48 animate-pulse rounded-lg bg-[var(--on-dark)]/10" />}
          {unavailable && <p className="px-6 text-center text-sm text-[var(--on-dark)]/80">{t("볼 수 없는 그림이에요.")}</p>}
        </div>
        <div className="flex min-w-0 flex-col md:min-h-0 md:overflow-hidden">
          <div className="flex items-start justify-between gap-3 sticky top-0 z-20 border-b border-[var(--border)] bg-[var(--background)] p-5 md:static md:shrink-0">
            <div className="min-w-0 space-y-1">
              {view?.badge && <span className="inline-block rounded bg-[var(--surface-2)] px-2 py-1 text-[10px] font-medium text-[var(--muted)]">{view.badge}</span>}
              <h2 className="truncate text-lg font-semibold">{view?.title ?? (unavailable ? t("볼 수 없는 그림이에요") : t("불러오는 중…"))}</h2>
              {view && (
                <p className="flex min-w-0 items-center gap-1 text-xs text-[var(--muted)]">
                  {view.creator
                    ? <AuthorLink author={view.creator.value} fallback={view.creator.fallback} className="min-w-0" />
                    : <><span aria-hidden="true" className="h-4 w-4 rounded-full bg-[var(--accent)]/20" />{view.byline}</>}
                  {view.createdAt && <span className="shrink-0">· {new Date(view.createdAt).toLocaleDateString(t.tag)}</span>}
                </p>
              )}
            </div>
            <Button variant="ghost" size="icon" type="button" onClick={onClose} aria-label={t("닫기")} className="-mr-2 -mt-2 shrink-0 text-[var(--muted)]"><X size={18} aria-hidden="true" /></Button>
          </div>
          {unavailable ? (
            <p className="p-5 text-sm text-[var(--muted)]">{t("작가가 이 그림을 비공개로 바꿨거나 삭제했어요.")}</p>
          ) : view && (
            <div className="flex flex-col gap-5 p-5 md:min-h-0 md:flex-1 md:overflow-y-auto md:overscroll-contain">
              {view.directing && <DirectingPanel key={detailPath(target)} directing={view.directing} />}
              {view.characters.length > 0 && <WorkCast characters={view.characters} returnPath={detailPath(target)} />}
              {view.author && <AuthorPanel author={view.author} />}
            </div>
          )}
        </div>
      </div>
      {!unavailable && view && (
        <div className="shrink-0 space-y-2 border-t border-[var(--border)] px-5 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 md:col-start-2 md:pb-5 md:pt-4">
          <div className="flex gap-2 md:flex-col">
            {view.fullHref && (
              <Button size="lg" type="button" onClick={() => setMaking(true)} className="flex-1 px-2 md:flex-none">
                <Wand2 size={15} aria-hidden="true" /> {t("이 구도로 만들기")}
              </Button>
            )}
            <ButtonLink variant={view.fullHref ? "outline" : "default"} size="lg" href={view.compositionHref} className="flex-1 px-2 md:flex-none">
              <Repeat2 size={15} aria-hidden="true" /> {view.fullHref ? t("구도만 가져오기") : t("이 구도로 만들기")}
            </ButtonLink>
          </div>
          <div className="flex items-center justify-between gap-3 md:flex-col md:gap-2">
            {view.fullHref && <p className="min-w-0 text-[11px] text-[var(--muted)]">{t("내 캐릭터로 바꿔서 그려요.")}</p>}
            <Button variant="link" size="text" type="button" onClick={() => {
              void navigator.clipboard.writeText(`${window.location.origin}${detailPath(target)}`).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); });
            }} className="ms-auto min-h-10 shrink-0 md:ms-0 md:min-h-0 md:w-full">{copied ? t("링크를 복사했어요") : t("공유 링크 복사")}</Button>
          </div>
        </div>
      )}
      {making && <MakeWindow target={target} onClose={closeMaking} />}
    </div>
  );
}
