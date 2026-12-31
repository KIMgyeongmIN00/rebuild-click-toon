import type { Figure, PoseState } from "@/types/pose";
import type { Visibility } from "@/lib/pose/saved-scenes";
import type { AccountSavedPose } from "@/lib/data/queries";
import type { PublicAuthor } from "./creator";

/** Settings a result was generated with, read from its generation record (not the current workshop). */
export type ResultSettings = {
  style: PoseState["style"] | null;
  aspect: PoseState["aspect"] | null;
  light: PoseState["light2d"] | null;
  distortion: PoseState["distortion"] | null;
  renderMode: PoseState["renderMode"] | null;
  background?: PoseState["background"] | null;
  /** Drawn in the author's own style (내 그림체). Only the fact is public, never which style or its pictures. */
  ownStyle?: true;
};

type Counts = {
  uses: number; likes: number; liked: boolean; mine: boolean;
  /** Public author (QA-10): nickname, picture and /creators/{id}. null before migration 0012 or on a lookup error. */
  author?: PublicAuthor | null;
};

/** A public saved pose in the feed: opens the 원작자 정보 window. */
export type PoseFeedItem = AccountSavedPose & Counts & { kind: "pose" };

/** A public generation result in the feed: opens the 디렉팅 window. */
export type ResultFeedItem = Counts & {
  kind: "result";
  id: string;
  image: string | null;
  /** Picture width / height (3:4 = 0.75), from the stored pose aspect; 3:4 for older rows. Reserves the card's box before the picture loads. */
  aspect: number;
  createdAt: number;
  visibility: Exclude<Visibility, "private">;
  /** Figures without characters, for the silhouette and "이 구도로 만들기". */
  figures: Figure[];
  camera: PoseState["camera"] | null;
  settings: ResultSettings;
  /** The owner's own title (내 작품), only for a public result. null: none, or before migration 0018. Shown instead of the automatic name. */
  title?: string | null;
  tags: string[];
};

export type FeedItem = PoseFeedItem | ResultFeedItem;

/**
 * A character in a public work, when it is shared or was made by someone other than the work's author.
 * "closed": no longer shared, so only its maker is named.
 */
export type CastCharacter =
  | { state: "mine" | "saved" | "open"; id: string; name: string; image: string; maker: PublicAuthor | null }
  | { state: "closed"; maker: PublicAuthor | null };

/** The detail window's data. Results add the extra instruction unless the author hid it. */
export type FeedDetail =
  | (PoseFeedItem & { description: string | null })
  | (ResultFeedItem & { extraPrompt: string | null; promptHidden: boolean; characters: CastCharacter[] });
