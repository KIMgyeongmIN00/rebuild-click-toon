import type { Figure, PoseState } from "@/types/pose";
import type { Visibility } from "@/lib/pose/saved-scenes";
import type { AccountSavedPose } from "@/lib/data/queries";

/** Settings a result was generated with, read from its generation record (not the current workshop). */
export type ResultSettings = {
  style: PoseState["style"] | null;
  aspect: PoseState["aspect"] | null;
  light: PoseState["light2d"] | null;
  distortion: PoseState["distortion"] | null;
  renderMode: PoseState["renderMode"] | null;
  background?: PoseState["background"] | null;
};

type Counts = { uses: number; likes: number; liked: boolean; mine: boolean };

/** A public saved pose in the feed: opens the 원작자 정보 window. */
export type PoseFeedItem = AccountSavedPose & Counts & { kind: "pose" };

/** A public generation result in the feed: opens the 디렉팅 window. */
export type ResultFeedItem = Counts & {
  kind: "result";
  id: string;
  image: string | null;
  createdAt: number;
  visibility: Exclude<Visibility, "private">;
  /** Figures without characters, for the silhouette and "이 구도로 만들기". */
  figures: Figure[];
  camera: PoseState["camera"] | null;
  settings: ResultSettings;
  tags: string[];
};

export type FeedItem = PoseFeedItem | ResultFeedItem;

/** The detail window's data. Results add the extra instruction unless the author hid it. */
export type FeedDetail =
  | (PoseFeedItem & { description: string | null })
  | (ResultFeedItem & { extraPrompt: string | null; promptHidden: boolean });
