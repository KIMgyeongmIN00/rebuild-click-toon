import { useT } from "@/lib/i18n/client";
import Link from "next/link";
import { User } from "lucide-react";
import { cn } from "@/lib/utils";
import { creatorPath, type PublicAuthor } from "@/lib/feed/creator";

/** A creator's round picture, or a quiet placeholder when there is none. */
export function CreatorAvatar({ author, className }: { author: Pick<PublicAuthor, "avatar"> | null | undefined; className?: string }) {
  if (author?.avatar) {
    // eslint-disable-next-line @next/next/no-img-element -- public storage URL, small square
    return <img src={author.avatar} alt="" loading="lazy" decoding="async" className={cn("shrink-0 rounded-full bg-[var(--surface-2)] object-cover", className)} />;
  }
  return (
    <span aria-hidden="true" className={cn("flex shrink-0 items-center justify-center rounded-full bg-[var(--surface-2)] text-[var(--muted)]", className)}>
      <User className="h-3/5 w-3/5" strokeWidth={1.75} />
    </span>
  );
}

/**
 * "아바타 + 작가 이름" linking to /creators/{id}. Without an author (older data, or
 * migration 0012 not applied yet) it shows the fallback name without a link.
 */
export function AuthorLink({ author, fallback, className, avatarClassName }: {
  author: PublicAuthor | null | undefined;
  fallback: string;
  className?: string;
  avatarClassName?: string;
}) {
  const t = useT();
  if (!author) {
    return (
      <span className={cn("inline-flex min-w-0 items-center gap-1", className)}>
        <CreatorAvatar author={null} className={avatarClassName ?? "h-4 w-4"} />
        <span className="truncate">{t(fallback)}</span>
      </span>
    );
  }
  return (
    <Link href={creatorPath(author.id)} onClick={(event) => event.stopPropagation()}
      className={cn("inline-flex min-w-0 items-center gap-1 rounded hover:text-[var(--foreground)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50", className)}>
      <CreatorAvatar author={author} className={avatarClassName ?? "h-4 w-4"} />
      <span className="truncate">{author.name}</span>
    </Link>
  );
}
