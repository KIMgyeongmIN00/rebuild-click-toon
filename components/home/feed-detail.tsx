"use client";

import { useEffect, useRef, useState } from "react";
import { useDialogFocus } from "@/lib/ui/use-dialog-focus";
import Link from "next/link";
import { ArrowLeft, ChevronLeft, ChevronRight, Copy, Lock, Repeat2, Wand2, X } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { PoseSilhouette } from "@/components/pose-editor/workshop/pose-silhouette";
import { styleSample } from "@/components/pose-editor/workshop/style-picker";
import { LIGHT_PRESETS } from "@/components/pose-editor/workshop/light-presets";
import { DISTORTIONS } from "@/lib/distortion";
import { PAINT_STYLES, TONES } from "@/lib/pose/paint-styles";
import { EXAMPLE_PICTURES, exampleImage, type ExamplePicture } from "@/lib/home/example-feed";
import { feedDetailQuery } from "@/lib/data/queries";
import type { FeedDetail, ResultSettings } from "@/lib/feed/types";
import type { SilhouetteFigure } from "@/lib/pose/pose-silhouette";
import type { Figure } from "@/types/pose";
import { AuthorLink } from "@/components/profile/creator-avatar";
import type { PublicAuthor } from "@/lib/feed/creator";
import { compositionInfo } from "./composition-info";
import { FRIENDLY } from "@/lib/ui/friendly-error";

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

/** "현대 웹툰 · 2인 장면" — results have no title of their own. */
export const resultTitle = (settings: ResultSettings, figureCount: number) =>
  `${settings.style ? PAINT_STYLES[settings.style].label : "클릭툰"} · ${figureCount >= 2 ? `${figureCount}인 장면` : "한 장면"}`;

function lightLabel(light: NonNullable<ResultSettings["light"]>) {
  const preset = LIGHT_PRESETS.find((item) => item.light.x === light.x && item.light.y === light.y && item.light.intensity === light.intensity);
  const horizontal = light.x < -0.33 ? "왼쪽" : light.x > 0.33 ? "오른쪽" : "가운데";
  const vertical = light.y > 0.33 ? "위" : light.y < -0.33 ? "아래" : "";
  return { type: preset?.label ?? "직접 조정", position: vertical ? `${horizontal} ${vertical}` : horizontal };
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
  directing: { settings: ResultSettings | null; prompt: string | null; promptHidden: boolean; promptKnown: boolean } | null;
  author: { creator: { value: PublicAuthor | null; fallback: string }; tags: string[]; scope: string; description: string | null } | null;
  fullHref: string | null;
  compositionHref: string;
};

const SCOPE_LABELS: Record<string, string> = { scene: "장면 전체", figure: "인물 한 명", camera: "카메라 각도" };

function exampleView(picture: ExamplePicture): View | null {
  const info = compositionInfo(picture.key);
  if (!info) return null;
  return {
    title: picture.title, byline: `${picture.cast.join(" · ")} · ${PAINT_STYLES[picture.style].label}`, creator: null, badge: "운영 예시",
    image: exampleImage(picture), ratio: picture.ratio, figures: info.figures, createdAt: null,
    directing: { settings: { style: picture.style, aspect: null, light: null, distortion: null, renderMode: null }, prompt: null, promptHidden: false, promptKnown: false },
    author: null,
    fullHref: `${info.href}&style=${picture.style}`, compositionHref: info.href,
  };
}

function itemView(item: FeedDetail): View {
  // Before migration 0012 there is no author: the old wording, without a link.
  const fallback = item.mine ? "내 작품" : "클릭툰 작가";
  const creator = { value: item.author ?? null, fallback };
  if (item.kind === "result") {
    return {
      title: resultTitle(item.settings, item.figures.length), byline: fallback, creator, badge: null,
      image: item.image, ratio: null, figures: silhouetteOf(item.figures), createdAt: item.createdAt,
      directing: { settings: item.settings, prompt: item.extraPrompt, promptHidden: item.promptHidden, promptKnown: true },
      author: null,
      fullHref: `/workshop?from=${item.id}&mode=full`, compositionHref: `/workshop?from=${item.id}&mode=composition`,
    };
  }
  const figures: SilhouetteFigure[] = item.scope === "figure" ? [{ pose: item.pose }] : item.scope === "scene" ? silhouetteOf(item.figures) : [];
  return {
    title: item.name, byline: fallback, creator, badge: "자세",
    image: item.resultUrl ?? item.thumbUrl ?? null, ratio: null, figures, createdAt: item.createdAt,
    directing: null,
    author: { creator, tags: item.tags, scope: SCOPE_LABELS[item.scope] ?? item.scope, description: item.description },
    fullHref: null, compositionHref: `/workshop?saved=${item.id}`,
  };
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 py-2 text-sm">
      <dt className="shrink-0 text-[var(--muted)]">{label}</dt>
      <dd className="min-w-0 text-right">{children}</dd>
    </div>
  );
}

const NONE = <span className="text-[var(--muted)]">기록 없음</span>;

function DirectingPanel({ directing }: { directing: NonNullable<View["directing"]> }) {
  const { settings } = directing;
  const light = settings?.light ? lightLabel(settings.light) : null;
  const distortion = settings?.distortion;
  return <>
    <section aria-labelledby="detail-settings" className="space-y-1">
      <h3 id="detail-settings" className="text-xs font-semibold text-[var(--muted)]">생성 설정</h3>
      <dl className="divide-y divide-[var(--border)]">
        <Row label="그림 스타일">{settings?.style ? (
          <span className="inline-flex items-center gap-2">
            {styleSample(settings.style) && <>
              {/* eslint-disable-next-line @next/next/no-img-element -- static style sample */}
              <img src={styleSample(settings.style)!} alt="" className="h-8 w-10 rounded object-cover object-top" />
            </>}
            {PAINT_STYLES[settings.style].legacy ? PAINT_STYLES[settings.style].label : `${TONES[PAINT_STYLES[settings.style].tone].label} · ${PAINT_STYLES[settings.style].label}`}
          </span>
        ) : NONE}</Row>
        {settings?.background && <Row label="배경">{settings.background === "white" ? "흰색 단일 배경" : settings.background === "transparent" ? "투명 배경" : "자동 배경"}</Row>}
        <Row label="화면 비율">{settings?.aspect ?? NONE}</Row>
        <Row label="조명">{settings?.light && light ? (
          <span className="inline-flex flex-wrap items-center justify-end gap-x-2">
            <span>{light.type}</span>
            <span className="text-[var(--muted)]">{light.position} · 강도 {settings.light.intensity.toFixed(1)}</span>
            <span className="inline-flex items-center gap-1 text-[var(--muted)]"><span aria-hidden="true" className="h-3 w-3 rounded-full border border-[var(--border)]" style={{ background: settings.light.color }} />{settings.light.color}</span>
          </span>
        ) : NONE}</Row>
        <Row label="렌즈 왜곡">{distortion ? (
          distortion.type === "none" ? "없음" : `${DISTORTIONS.find((item) => item.id === distortion.type)?.label ?? distortion.type} · ${Math.round(distortion.strength * 100)}%`
        ) : NONE}</Row>
      </dl>
    </section>
    <section aria-labelledby="detail-prompt" className="space-y-2">
      <h3 id="detail-prompt" className="text-xs font-semibold text-[var(--muted)]">추가 지시 (프롬프트)</h3>
      {directing.promptHidden ? (
        <p className="flex items-start gap-2 rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface-2)] p-3 text-sm text-[var(--muted)]">
          <Lock size={15} className=" shrink-0" aria-hidden="true" />
          <span>원작자가 추가 지시를 공개하지 않았어요. 이 그림은 <b className="font-medium text-[var(--foreground)]">구도만 공개</b>로 올라와 있어 그림과 생성 설정만 볼 수 있어요.</span>
        </p>
      ) : !directing.promptKnown ? (
        <p className="rounded-xl bg-[var(--surface-2)] p-3 text-sm text-[var(--muted)]">기록 없음</p>
      ) : directing.prompt ? (
        <div className="space-y-2 rounded-xl bg-[var(--surface-2)] p-3">
          <p className="whitespace-pre-wrap break-words text-sm">{directing.prompt}</p>
          <button type="button" onClick={() => void navigator.clipboard.writeText(directing.prompt!).then(() => toast.success("추가 지시를 복사했어요."), () => toast.error(FRIENDLY.copyFailed))}
            className="flex items-center gap-1 text-xs font-medium text-[var(--accent)] hover:underline"><Copy size={12} aria-hidden="true" /> 복사</button>
        </div>
      ) : (
        <p className="rounded-xl bg-[var(--surface-2)] p-3 text-sm text-[var(--muted)]">추가 지시 없음</p>
      )}
    </section>
  </>;
}

function AuthorPanel({ author }: { author: NonNullable<View["author"]> }) {
  return (
    <section aria-labelledby="detail-author" className="space-y-1">
      <h3 id="detail-author" className="text-xs font-semibold text-[var(--muted)]">원작자 정보</h3>
      <dl className="divide-y divide-[var(--border)]">
        <Row label="작가"><AuthorLink author={author.creator.value} fallback={author.creator.fallback} className="max-w-full justify-end" avatarClassName="h-5 w-5" /></Row>
        <Row label="저장 범위">{author.scope}</Row>
        <Row label="상황 태그">{author.tags.length ? author.tags.map((tag) => `#${tag}`).join(" ") : <span className="text-[var(--muted)]">없음</span>}</Row>
      </dl>
      {author.description && (
        <div className="space-y-1 pt-2">
          <p className="text-xs font-semibold text-[var(--muted)]">원작자 설명</p>
          <p className="whitespace-pre-wrap break-words rounded-xl bg-[var(--surface-2)] p-3 text-sm">{author.description}</p>
        </div>
      )}
    </section>
  );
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
  const picture = target.kind === "example" ? EXAMPLE_PICTURES.find((item) => item.id === target.pictureId) ?? null : null;
  const detail = useQuery({ ...feedDetailQuery(target.kind === "item" ? target.id : ""), enabled: target.kind === "item" });
  const view: View | null = picture ? exampleView(picture) : detail.data ? itemView(detail.data) : null;
  const unavailable = target.kind === "item" ? detail.isSuccess && !detail.data : !view;
  const [copied, setCopied] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useDialogFocus(root, variant === "modal");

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

  const shell = variant === "modal"
    ? "relative grid max-h-[92dvh] w-full max-w-5xl overflow-hidden rounded-t-2xl bg-[var(--background)] shadow-2xl sm:rounded-2xl md:grid-cols-[minmax(0,1fr)_340px]"
    : "relative mx-auto grid w-full max-w-5xl overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--background)] md:grid-cols-[minmax(0,1fr)_340px]";

  return (
    <div ref={root} role={variant === "modal" ? "dialog" : undefined} aria-modal={variant === "modal" ? true : undefined} aria-label={view ? `${view.title} 상세` : "그림 상세"} className={shell}
      onMouseDown={(event) => event.stopPropagation()}>
      <div className="relative flex min-h-[280px] items-center justify-center bg-[#16131a] md:min-h-[520px]">
        <button type="button" onClick={onClose} aria-label={variant === "modal" ? "닫기" : "홈으로"} className="absolute left-3 top-3 z-10 rounded-full bg-black/40 p-2 text-white transition hover:bg-black/60"><ArrowLeft size={18} aria-hidden="true" /></button>
        {onPrev && <button type="button" onClick={onPrev} aria-label="이전 그림" className="absolute left-3 top-1/2 z-10 -translate-y-1/2 rounded-full bg-black/40 p-2 text-white transition hover:bg-black/60"><ChevronLeft size={20} aria-hidden="true" /></button>}
        {onNext && <button type="button" onClick={onNext} aria-label="다음 그림" className="absolute right-3 top-1/2 z-10 -translate-y-1/2 rounded-full bg-black/40 p-2 text-white transition hover:bg-black/60"><ChevronRight size={20} aria-hidden="true" /></button>}
        {view?.image
          // eslint-disable-next-line @next/next/no-img-element -- static example or signed storage URL
          ? <img src={view.image} alt={view.title} draggable={false} onContextMenu={(event) => event.preventDefault()} className="max-h-[60dvh] w-full select-none object-contain md:max-h-[86dvh]" />
          : view ? <PoseSilhouette figures={view.figures} className="h-64 w-64 text-[#e9e4f0]" />
          : !unavailable && <div className="h-64 w-48 animate-pulse rounded-xl bg-white/10" />}
        {unavailable && <p className="px-6 text-center text-sm text-white/80">볼 수 없는 그림이에요.</p>}
      </div>
      <div className="flex max-h-[92dvh] min-h-0 flex-col overflow-y-auto">
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border)] p-5">
          <div className="min-w-0 space-y-1">
            {view?.badge && <span className="inline-block rounded-full bg-[var(--surface-2)] px-2 py-1 text-[10px] font-medium text-[var(--muted)]">{view.badge}</span>}
            <h2 className="truncate text-lg font-semibold">{view?.title ?? (unavailable ? "볼 수 없는 그림이에요" : "불러오는 중…")}</h2>
            {view && (
              <p className="flex min-w-0 items-center gap-1 text-xs text-[var(--muted)]">
                {view.creator
                  ? <AuthorLink author={view.creator.value} fallback={view.creator.fallback} className="min-w-0" />
                  : <><span aria-hidden="true" className="h-4 w-4 rounded-full bg-[var(--accent)]/20" />{view.byline}</>}
                {view.createdAt && <span className="shrink-0">· {new Date(view.createdAt).toLocaleDateString("ko-KR")}</span>}
              </p>
            )}
          </div>
          <button type="button" onClick={onClose} aria-label="닫기" className="rounded-md p-1 text-[var(--muted)] hover:text-[var(--foreground)]"><X size={18} aria-hidden="true" /></button>
        </div>
        {unavailable ? (
          <p className="p-5 text-sm text-[var(--muted)]">작가가 이 그림을 비공개로 바꿨거나 삭제했어요.</p>
        ) : view && (
          <div className="flex flex-1 flex-col gap-5 p-5">
            {view.directing && <DirectingPanel directing={view.directing} />}
            {view.author && <AuthorPanel author={view.author} />}
            <div className="mt-auto space-y-2 pt-2">
              {view.fullHref && (
                <Link href={view.fullHref} className="flex w-full items-center justify-center gap-1 rounded-xl bg-[var(--accent)] px-4 py-3 text-sm font-semibold text-[var(--accent-fg)] transition hover:opacity-90">
                  <Wand2 size={15} aria-hidden="true" /> 이 설정 그대로 만들기
                </Link>
              )}
              <Link href={view.compositionHref} className={`flex w-full items-center justify-center gap-1 rounded-xl px-4 py-3 text-sm font-semibold transition ${view.fullHref ? "border border-[var(--border)] bg-[var(--surface)] hover:border-[var(--accent)]/60" : "bg-[var(--accent)] text-[var(--accent-fg)] hover:opacity-90"}`}>
                <Repeat2 size={15} aria-hidden="true" /> {view.fullHref ? "구도만 가져오기" : "이 구도로 만들기"}
              </Link>
              {view.fullHref && <p className="text-center text-[11px] text-[var(--muted)]">캐릭터는 비워 두고 열어요. 내 캐릭터로 바꿔 쓰세요.</p>}
              <button type="button" onClick={() => {
                void navigator.clipboard.writeText(`${window.location.origin}${detailPath(target)}`).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); });
              }} className="w-full text-center text-xs text-[var(--muted)] hover:text-[var(--foreground)]">{copied ? "링크를 복사했어요" : "공유 링크 복사"}</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
