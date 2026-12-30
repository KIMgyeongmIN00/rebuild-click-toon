"use client";
import { useT } from "@/lib/i18n/client";
import type { Translate } from "@/lib/i18n/translate";
import { Fragment, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "@/lib/ui/toast";
import { RefreshCw } from "lucide-react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ChoiceGroup, StepDots } from "@/components/characters/choice-group";
import { ImageRow } from "@/components/characters/image-drop";
import { startConcept, waitForConcept } from "@/components/characters/concept-job";
import { ChoiceButton } from "@/components/ui/choice-button";
import { drawingStylesQuery, invalidateCharacters } from "@/lib/data/queries";
import { track } from "@/lib/analytics/browser";
import { NAME_MAX, NOTE_MAX, REFERENCE_LIMITS, STEPS, creationMeta, missingOn, valuesOf, type ReferenceRole } from "@/lib/characters/creation";
import { characterMetaSchema, type Creation, type CreationKey } from "@/types/character";
import { FRIENDLY, FriendlyError, friendlyMessage, friendlyResponseError } from "@/lib/ui/friendly-error";

type Draft = { step: number; creation: Creation; name: string; note: string };
type Images = Record<ReferenceRole, File[]>;
const DRAFT_KEY = "clicktoon:character-draft";
const EMPTY: Draft = { step: 0, creation: {}, name: "", note: "" };

/** Steps and answers only: pictures cannot be kept in this storage. */
export function readDraft(): Draft {
  try {
    const saved = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? "null");
    const creation = characterMetaSchema.shape.creation.safeParse(saved?.creation);
    if (!saved || !creation.success) return EMPTY;
    return { step: Math.min(STEPS.length - 1, Math.max(0, Number(saved.step) || 0)), creation: creation.data ?? {}, name: String(saved.name ?? "").slice(0, NAME_MAX), note: String(saved.note ?? "").slice(0, NOTE_MAX) };
  } catch { return EMPTY; }
}
function saveDraft(draft: Draft | null) {
  try {
    if (draft) localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    else localStorage.removeItem(DRAFT_KEY);
  } catch { /* storage is off: the draft lasts as long as the page */ }
}

const ROLES: Record<ReferenceRole, { step: number; label: string; hint: string }> = {
  style: { step: 2, label: "원하는 그림체", hint: "원하는 그림체의 그림을 넣어 주세요. 선과 채색 느낌만 따라 그려요. 비우면 클릭툰 기본 그림체로 그려요." },
  outfit: { step: 3, label: "원하는 옷·소품 이미지", hint: "입히고 싶은 옷이나 소품 사진을 넣어 주세요. 고른 항목과 다르면 이미지를 먼저 따라요." },
  mood: { step: 4, label: "전체 참고 이미지", hint: "캐릭터 전체 느낌을 보여 주는 이미지를 넣어 주세요. 분위기와 색감을 참고해요." },
};
const SUMMARY: { label: string; keys: CreationKey[] }[] = [
  { label: "성별", keys: ["gender"] }, { label: "연령·체형", keys: ["age", "build", "height"] }, { label: "장르", keys: ["genre"] }, { label: "직업", keys: ["job"] },
  { label: "머리·얼굴", keys: ["hair", "hairColor", "face"] }, { label: "의상", keys: ["outfit"] }, { label: "소품", keys: ["props"] }, { label: "분위기", keys: ["mood"] },
];

const pictures = (t: Translate, files: File[]) => files.length ? t("이미지 {0}장", files.length) : "";

function Summary({ creation, images, styleName }: { creation: Creation; images: Images; styleName: string }) {
  const t = useT();
  const rows = [...SUMMARY.map(({ label, keys }) => ({ label, text: keys.map((key) => { const text = valuesOf(creation, key).map((value) => t(value)).join(", "); return text && key === "height" ? t("키 {0}", text) : text; }).filter(Boolean).join(" · ") })), { label: t("그림체"), text: styleName || pictures(t, images.style) }, { label: t("참고 이미지"), text: pictures(t, [...images.outfit, ...images.mood]) }];
  return (
    <>
      <dl className="space-y-2 text-xs">
        {rows.map(({ label, text }) => (
          <div key={label} className="grid grid-cols-[5rem_1fr] gap-2"><dt className="text-[var(--muted)]">{t(label)}</dt><dd className={text ? "min-w-0 break-words font-medium" : "text-[var(--muted)]"}>{t(text) || t("아직 안 골랐어요")}</dd></div>
        ))}
      </dl>
      <p className="mt-3 border-t border-[var(--border)] pt-3 text-[11px] text-[var(--muted)]">{t("고른 내용은 단계를 눌러 언제든 바꿀 수 있어요.")}</p>
    </>
  );
}

export function CreateFunnel({ signedIn, cost, onBack }: { signedIn: boolean; cost: string; onBack: () => void }) {
  const t = useT();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState(readDraft);
  const [images, setImages] = useState<Images>({ style: [], outfit: [], mood: [] });
  const [ownStyle, setOwnStyle] = useState<string | null>(null);
  const myStyles = useQuery({ ...drawingStylesQuery, enabled: signedIn }).data?.items ?? [];
  const styleName = myStyles.find((item) => item.id === ownStyle)?.name ?? "";
  const [asked, setAsked] = useState(false);
  const [phase, setPhase] = useState<"form" | "drawing">("form");
  const [error, setError] = useState("");
  const [made, setMade] = useState<{ id: string; url: string } | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const waiting = useRef<AbortController | null>(null);
  useEffect(() => () => waiting.current?.abort(), []);

  const { step, creation, name, note } = draft;
  const last = step === STEPS.length - 1;
  const missing = missingOn(step, creation, name, images.outfit.length);
  const update = (patch: Partial<Draft>) => { const next = { ...draft, ...patch }; setDraft(next); saveDraft(next); };
  function go(to: number) {
    if (to < 0) return onBack();
    setAsked(false);
    setError("");
    update({ step: to });
    window.scrollTo({ top: 0 });
    requestAnimationFrame(() => heading.current?.focus({ preventScroll: true }));
  }

  async function next() {
    if (missing) return setAsked(true);
    if (!last) { track("character_step_completed", { step }); return go(step + 1); }
    // An answer may have been removed after its step was passed.
    const open = STEPS.findIndex((_, i) => missingOn(i, creation, name, images.outfit.length));
    if (open >= 0) { go(open); return setAsked(true); }
    if (!signedIn) return router.push("/login?next=/characters/new");
    setPhase("drawing");
    setError("");
    const abort = new AbortController();
    waiting.current = abort;
    try {
      const form = new FormData();
      form.set("mode", "create");
      form.set("name", name.trim());
      form.set("meta", JSON.stringify(creationMeta(creation, note)));
      for (const role of Object.keys(ROLES) as ReferenceRole[]) for (const file of images[role]) form.append(role, file);
      if (styleName) { form.delete("style"); form.set("drawingStyleId", ownStyle!); }
      const job = await startConcept(form);
      invalidateCharacters(queryClient);
      const result = await waitForConcept(job.generationId, abort.signal);
      if (!result) {
        toast.info(FRIENDLY.stillRunningConcept, { duration: 10000 });
        saveDraft(null);
        return router.replace("/characters");
      }
      const adopted = await fetch(`/api/characters/${job.characterId}/adopt-concept`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ generationId: job.generationId }) });
      if (!adopted.ok) throw new FriendlyError(friendlyResponseError("character", adopted.status, (await adopted.json().catch(() => ({}))).code));
      saveDraft(null);
      setMade({ id: job.characterId, url: result.url });
    } catch (cause) {
      if (abort.signal.aborted) return;
      setError(friendlyMessage(cause, FRIENDLY.busy));
    }
    setPhase("form");
    invalidateCharacters(queryClient);
  }

  if (made) return (
    <div className="flex flex-col items-center gap-4 py-6 text-center">
      {/* eslint-disable-next-line @next/next/no-img-element -- private result */}
      <img src={made.url} alt={t("{0} 완성 그림", name)} className="max-h-[52dvh] max-w-full rounded-lg bg-[var(--surface-2)]" />
      <div><h1 className="text-xl font-semibold tracking-tight">{t("{0} 캐릭터가 준비됐어요", name)}</h1>
        <p className="mt-1 text-sm text-[var(--muted)]">{[...valuesOf(creation, "genre"), ...valuesOf(creation, "job")].map((value) => t(value)).join(" · ")}</p></div>
      <div className="flex w-full flex-col justify-center gap-2 sm:w-auto sm:flex-row-reverse">
        <ButtonLink size="lg" href={`/workshop?character=${made.id}`}>{t("포즈 작업실에서 바로 쓰기")}</ButtonLink>
        <ButtonLink size="lg" variant="outline" href="/characters">{t("캐릭터 모음")}</ButtonLink>
        <Button size="lg" variant="outline" type="button" onClick={() => { setMade(null); go(0); }}>{t("고른 내용 바꿔서 다시 만들기")}</Button>
      </div>
    </div>
  );
  if (phase === "drawing") return (
    <div role="status" className="flex min-h-80 flex-col items-center justify-center gap-3 text-center text-sm text-[var(--muted)]">
      <RefreshCw size={24} aria-hidden="true" className="animate-spin" />
      <p className="font-medium text-[var(--foreground)]">{t("{0} 캐릭터를 그리고 있어요", name)}</p>
      <p className="break-keep">{t("1~2분쯤 걸려요. 화면을 나가도 계속 그리고, 끝나면 캐릭터 모음에 담겨요.")}</p>
    </div>
  );

  const current = STEPS[step];
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_260px]">
      <div className="min-w-0">
        <StepDots labels={STEPS.map(({ label }) => label)} step={step} onStep={go} />
        <h1 ref={heading} tabIndex={-1} className="mt-4 text-xl font-semibold tracking-tight focus-visible:outline-none">{t(current.title)}</h1>
        <p className="mt-1 text-sm text-[var(--muted)]">{t(current.hint)}</p>
        <div className="mt-6 space-y-6">
          {current.groups.map((key) => <ChoiceGroup key={key} id={key} creation={creation} onChange={(value) => update({ creation: value })} />)}
          {last && (
            <>
              <div className="space-y-2"><Label htmlFor="character-name">{t("이름")}</Label><Input id="character-name" value={name} maxLength={NAME_MAX} onChange={(event) => update({ name: event.target.value })} placeholder={t("캐릭터 이름")} className="h-10" /></div>
              <div className="space-y-2"><Label htmlFor="character-note">{t("추가 디테일 (선택)")}</Label><Textarea id="character-note" value={note} maxLength={NOTE_MAX} onChange={(event) => update({ note: event.target.value })} placeholder={t("고른 것 말고 더 넣고 싶은 내용이 있으면 적어 주세요. 예: 왼쪽 눈썹에 흉터, 낡은 붉은 목도리")} /></div>
            </>
          )}
          {(Object.keys(ROLES) as ReferenceRole[]).filter((role) => ROLES[role].step === step).map((role) => (
            <Fragment key={role}>
              {role === "style" && myStyles.length > 0 && (
                <div className="space-y-2">
                  <h3 id="my-style-heading" className="text-sm font-semibold">{t("내 그림체")} <span className="ml-1 text-xs font-normal text-[var(--muted)]">{t("선택")}</span></h3>
                  <div role="group" aria-labelledby="my-style-heading" className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                    {myStyles.map((item) => (
                      <ChoiceButton look="card" key={item.id} selected={ownStyle === item.id} aria-pressed={ownStyle === item.id} onClick={() => setOwnStyle(ownStyle === item.id ? null : item.id)} className="min-w-0 overflow-hidden text-left">
                        {item.images[0]?.url
                          // eslint-disable-next-line @next/next/no-img-element -- private picture
                          ? <img src={item.images[0].url} alt="" loading="lazy" className="aspect-square w-full object-cover object-top" />
                          : <span aria-hidden="true" className="block aspect-square w-full bg-[var(--surface-2)]" />}
                        <span className="block truncate px-2 py-2 text-xs">{item.name}</span>
                      </ChoiceButton>
                    ))}
                  </div>
                </div>
              )}
              {!(role === "style" && styleName) && <ImageRow label={t(ROLES[role].label)} hint={t(ROLES[role].hint)} max={REFERENCE_LIMITS[role]} files={images[role]} onChange={(files) => setImages({ ...images, [role]: files })} />}
            </Fragment>
          ))}
          <details className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 lg:hidden"><summary className="cursor-pointer text-sm font-semibold">{t("지금까지 고른 캐릭터")}</summary><div className="mt-3"><Summary creation={creation} images={images} styleName={styleName} /></div></details>
        </div>
        <div className="sticky bottom-0 z-10 -mx-5 mt-8 border-t border-[var(--border)] bg-[var(--background)] px-5 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 sm:mx-0 sm:px-0">
          <p role="alert" className="text-sm text-[var(--danger)] [&:not(:empty)]:mb-3">{error ? `${error} ${FRIENDLY.failedNotCharged}` : asked && missing ? t(missing) : ""}</p>
          {last && !signedIn && <p className="mb-3 break-keep text-xs text-[var(--muted)]">{t("고른 내용은 로그인한 뒤에도 남아 있어요.{0}", Object.values(images).flat().length > 0 && t(" 참고 이미지는 다시 넣어 주세요."))}</p>}
          <div className="flex justify-between gap-3">
            <Button type="button" size="lg" variant="outline" onClick={() => go(step - 1)}>{t("이전")}</Button>
            <Button type="button" size="lg" onClick={() => void next()}>{!last ? t("다음") : !signedIn ? t("로그인하고 만들기") : t("캐릭터 만들기 · {0}", t(cost))}</Button>
          </div>
        </div>
      </div>
      <aside aria-label={t("지금까지 고른 캐릭터")} className="hidden self-start rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 lg:sticky lg:top-20 lg:block">
        <h2 className="mb-3 text-sm font-semibold">{t("지금까지 고른 캐릭터")}</h2>
        <Summary creation={creation} images={images} styleName={styleName} />
      </aside>
    </div>
  );
}
