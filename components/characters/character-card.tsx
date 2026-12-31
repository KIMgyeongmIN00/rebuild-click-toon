import { useT } from "@/lib/i18n/client";
import Link from "next/link";
import { CharacterWithUrls } from "@/types/character";

export function CharacterCard({ c }: { c: CharacterWithUrls }) {
  const t = useT();
  const img = c.thumb_url ?? c.ref_url;
  return (
    <Link
      href={`/characters/${c.id}`}
      className="group block overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)] transition hover:border-[var(--accent)]"
    >
      <div className="relative aspect-square w-full bg-[var(--surface-2)]">
        {img ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={img}
            alt={c.name}
            className="absolute inset-0 h-full w-full object-cover transition group-hover:scale-[1.02]"
          />
        ) : <p className="absolute inset-0 flex items-center justify-center text-xs text-[var(--muted)]">{c.pending ? t("그리는 중이에요") : t("그림을 불러오지 못했어요")}</p>}
      </div>
      <div className="space-y-1 p-3">
        <div className="flex items-center gap-2">
          <span className="min-w-0 truncate text-sm font-medium">{c.name}</span>
          {c.visibility === "shared" && <span className="ml-auto shrink-0 rounded bg-[var(--surface-2)] px-2 py-1 text-[10px] font-medium text-[var(--muted)]">{t("공유 중")}</span>}
        </div>
        <div className="truncate text-xs text-[var(--muted)]">
          {c.shared ? t("원작 {0}", c.shared.maker?.name ?? t("클릭툰 작가")) : c.meta?.mainConcept || "—"}
        </div>
      </div>
    </Link>
  );
}
