import type { SilhouetteFigure } from "@/lib/pose/pose-silhouette";
import { PAINT_STYLES } from "@/lib/pose/paint-styles";
import type { Figure } from "@/types/pose";
import { cardImageUrl } from "./public-images";
import type { FeedItem } from "./types";

/**
 * Public creator profile (QA-10): a nickname, an optional picture and the
 * creator's public works. Shared by the server routes and the browser, so no
 * server imports here. Nothing public ever carries the email or the auth id:
 * a creator is known by `public_id`, a random value stored in creator_profiles.
 */

/** creator_profiles.public_id: 10 lowercase hex characters, random (not derived from the auth id). */
export const PUBLIC_ID = /^[0-9a-f]{10}$/;

export const NICKNAME_MIN = 2;
export const NICKNAME_MAX = 12;
/** Korean syllables, Latin letters, digits and "_". No spaces, so no one can look like a default name. */
const NICKNAME_CHARS = /^[가-힣A-Za-z0-9_]+$/;

/** Names people could mistake for the service or its staff. Compared without case, digits or "_". */
const RESERVED_PARTS = ["클릭툰", "clicktoon", "관리자", "운영자", "운영팀", "어드민", "admin", "공식", "official", "고객센터", "moderator"];
const RESERVED_NAMES = ["운영", "staff", "스태프", "support", "system", "시스템", "root", "null", "undefined", "작가"];
/**
 * A small server-side blocklist (QA-10 minimum moderation). Matched as a part of
 * the name after removing digits and "_", so "씨1발" is caught. A report flow and
 * an admin tool are left for later (docs/rebuild/features/feed/2026-12-05-qa-10-creator-profile.md).
 */
const BLOCKED = [
  "시발", "씨발", "씨바", "병신", "븅신", "좆", "존나", "개새", "새끼", "지랄", "엠창", "니애미", "느금",
  "보지", "자지", "섹스", "야동", "강간", "창녀", "장애인새", "틀딱", "한남충", "김치녀", "일베", "fuck", "shit", "bitch", "sex", "porn",
  "nigger", "nigga", "rape", "whore", "slut", "dick", "pussy", "cunt", "nazi", "hitler",
];

export type NicknameCheck = { ok: true; nickname: string } | { ok: false; code: NicknameError };
export type NicknameError = "NICKNAME_LENGTH" | "NICKNAME_CHARS" | "NICKNAME_RESERVED" | "NICKNAME_BLOCKED";

export const NICKNAME_MESSAGES: Record<NicknameError | "NICKNAME_TAKEN", string> = {
  NICKNAME_LENGTH: `닉네임은 ${NICKNAME_MIN}~${NICKNAME_MAX}자로 정해 주세요.`,
  NICKNAME_CHARS: "닉네임에는 한글, 영문, 숫자, _만 쓸 수 있어요.",
  NICKNAME_RESERVED: "서비스나 운영자로 오해할 수 있는 이름은 쓸 수 없어요.",
  NICKNAME_BLOCKED: "쓸 수 없는 단어가 들어 있어요.",
  NICKNAME_TAKEN: "이미 다른 작가가 쓰고 있는 닉네임이에요.",
};

/** The key two nicknames are unique by: NFC, lower case. The DB index is lower(nickname) on the stored NFC value. */
export const nicknameKey = (nickname: string) => nickname.normalize("NFC").toLowerCase();

/** Checks a nickname the user typed. Returns the cleaned value to store (NFC, trimmed). */
export function checkNickname(input: unknown): NicknameCheck {
  if (typeof input !== "string") return { ok: false, code: "NICKNAME_LENGTH" };
  const nickname = input.normalize("NFC").trim();
  const length = [...nickname].length;
  if (length < NICKNAME_MIN || length > NICKNAME_MAX) return { ok: false, code: "NICKNAME_LENGTH" };
  if (!NICKNAME_CHARS.test(nickname)) return { ok: false, code: "NICKNAME_CHARS" };
  const bare = nicknameKey(nickname).replace(/[0-9_]/g, "");
  // "작가…" is how default names look ("작가 3F9A").
  if (bare.startsWith("작가") || RESERVED_NAMES.includes(bare) || RESERVED_PARTS.some((word) => bare.includes(word))) {
    return { ok: false, code: "NICKNAME_RESERVED" };
  }
  if (BLOCKED.some((word) => bare.includes(word))) return { ok: false, code: "NICKNAME_BLOCKED" };
  return { ok: true, nickname };
}

/** What a creator without a nickname is called: "작가 3F9A", from the random public id. */
export const defaultCreatorName = (publicId: string) => `작가 ${publicId.slice(0, 4).toUpperCase()}`;

/** The author shown on feed cards, details and the profile page. These keys only. */
export type PublicAuthor = {
  /** creator_profiles.public_id, for /creators/{id}. */
  id: string;
  name: string;
  avatar: string | null;
  /** false while the creator has not chosen a nickname (the name is the default one). */
  named: boolean;
};

export const PUBLIC_AUTHOR_KEYS = ["id", "name", "avatar", "named"] as const;

export const creatorPath = (publicId: string) => `/creators/${publicId}`;

/** A creator_profiles row to the public author. Never copies other columns (user_id stays on the server). */
export function toPublicAuthor(row: { public_id: string; nickname: string | null }, avatar: string | null): PublicAuthor {
  const nickname = row.nickname?.trim() || null;
  return { id: row.public_id, name: nickname ?? defaultCreatorName(row.public_id), avatar, named: !!nickname };
}

/** One card on the profile page. An allowlist: no owner, prompt, character or settings fields. */
export type CreatorWork = {
  kind: "result" | "pose";
  id: string;
  title: string;
  image: string | null;
  createdAt: number;
  likes: number;
  silhouette: SilhouetteFigure[];
};

export const CREATOR_WORK_KEYS = ["kind", "id", "title", "image", "createdAt", "likes", "silhouette"] as const;

const silhouetteOf = (figures: Figure[]): SilhouetteFigure[] =>
  figures.flatMap((figure) => figure.ultimateRigPose ? [{ pose: figure.ultimateRigPose, position: figure.position, rotationY: figure.rotationY }] : []);

/** What a public result is called everywhere: the owner's title, else "현대 웹툰 · 2인 장면". */
export const workTitle = (style: string | null, figureCount: number, title?: string | null) =>
  title?.trim() || `${style && style in PAINT_STYLES ? PAINT_STYLES[style as keyof typeof PAINT_STYLES].label : "클릭툰"} · ${figureCount >= 2 ? `${figureCount}인 장면` : "한 장면"}`;

/** A feed item to a profile card. Picks fields one by one, so new feed fields never leak here. */
export function toCreatorWork(item: FeedItem): CreatorWork {
  if (item.kind === "result") {
    return {
      kind: "result", id: item.id, title: workTitle(item.settings.style ?? null, item.figures.length, item.title), image: cardImageUrl(item.image),
      createdAt: item.createdAt, likes: item.likes, silhouette: silhouetteOf(item.figures),
    };
  }
  const silhouette: SilhouetteFigure[] = item.scope === "figure" ? [{ pose: item.pose }] : item.scope === "scene" ? silhouetteOf(item.figures) : [];
  // The pose thumbnail is left out (decided in QA-10, when it was a signed URL holding
  // `<user id>/…`; it is now /api/public-images and could be shown). The card draws the
  // silhouette instead (or the public result picture, if shown with one).
  return {
    kind: "pose", id: item.id, title: item.name, image: cardImageUrl(item.resultUrl ?? null),
    createdAt: item.createdAt, likes: item.likes, silhouette,
  };
}

/** The profile API response. */
export type CreatorPage = { creator: PublicAuthor; items: CreatorWork[]; next: string | null };

/** My own profile in 마이페이지. */
export type MyProfile = { author: PublicAuthor; nickname: string | null };
