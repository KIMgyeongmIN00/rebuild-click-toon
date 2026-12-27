import type { PaintStyle } from "../pose/paint-styles";

/**
 * Operator examples for the home page (H4/H5): pictures made from the
 * starter characters on the default compositions, shown while there are
 * few public pictures. Images live in public/ex-feed (/feed/{id} is the public detail link). They are marked as
 * examples and carry no made-up likes; use counts are real.
 */
export type ExamplePicture = {
  id: string;
  /** The composition it was drawn on, as recorded in composition_uses. */
  key: `preset:${string}` | `duo:${string}`;
  title: string;
  cast: string[];
  style: PaintStyle;
  tags: Situation[];
  /** width / height of the picture */
  ratio: number;
};

export const SITUATIONS = ["일상", "액션", "감정표현", "로맨스"] as const;
export type Situation = (typeof SITUATIONS)[number];

const P = 2 / 3, S = 1, L = 3 / 2;
export const EXAMPLE_PICTURES: ExamplePicture[] = [
  { id: "talk-kai-ria", key: "duo:talk", title: "카페에서 마주 보고 대화", cast: ["카일", "리아"], style: "modern_webtoon", tags: ["일상", "로맨스"], ratio: L },
  { id: "squat-kai", key: "preset:squat", title: "비 온 뒤 고양이와 눈맞춤", cast: ["카일"], style: "modern_webtoon", tags: ["일상"], ratio: P },
  { id: "run-haru", key: "preset:run", title: "지각 직전 전력 질주", cast: ["하루"], style: "anime_cut", tags: ["액션"], ratio: L },
  { id: "contrapposto-ria", key: "preset:contrapposto", title: "벚꽃길에서 기다리기", cast: ["리아"], style: "romance_fantasy", tags: ["로맨스", "일상"], ratio: P },
  { id: "high_five-haru-kai", key: "duo:high_five", title: "역전승 하이파이브", cast: ["하루", "카일"], style: "anime_cut", tags: ["감정표현", "액션"], ratio: L },
  { id: "jump-kai", key: "preset:jump", title: "합격 소식에 점프", cast: ["카일"], style: "modern_webtoon", tags: ["감정표현"], ratio: P },
  { id: "hug-ria-haru", key: "duo:hug", title: "기차역의 재회", cast: ["리아", "하루"], style: "watercolor", tags: ["감정표현"], ratio: P },
  { id: "standoff-haru-kai", key: "duo:standoff", title: "옥상 위의 대치", cast: ["하루", "카일"], style: "anime_cut", tags: ["액션"], ratio: L },
  { id: "selfie-ria", key: "preset:selfie", title: "햇살 좋은 날 셀카", cast: ["리아"], style: "modern_webtoon", tags: ["일상"], ratio: P },
  { id: "punch-haru", key: "preset:punch", title: "정면으로 날리는 펀치", cast: ["하루"], style: "mono_tone", tags: ["액션"], ratio: S },
  { id: "walk_together-kai-ria", key: "duo:walk_together", title: "은행나무 길 나란히 걷기", cast: ["카일", "리아"], style: "watercolor", tags: ["일상", "로맨스"], ratio: L },
  { id: "think-kai", key: "preset:think", title: "시험 전날 밤의 고민", cast: ["카일"], style: "line_sketch", tags: ["감정표현"], ratio: S },
  { id: "squat-haru", key: "preset:squat", title: "강가의 민들레", cast: ["하루"], style: "watercolor", tags: ["일상"], ratio: S },
  { id: "sit-ria", key: "preset:sit", title: "도서관 창가 의자에서", cast: ["리아"], style: "modern_webtoon", tags: ["일상"], ratio: P },
  { id: "action-haru", key: "preset:action", title: "밤거리 위로 날아차기", cast: ["하루"], style: "anime_cut", tags: ["액션"], ratio: S },
  { id: "wave-kai", key: "preset:wave", title: "광장 건너편 친구에게 인사", cast: ["카일"], style: "watercolor", tags: ["일상", "감정표현"], ratio: P },
  { id: "talk-kai-ria-2", key: "duo:talk", title: "노을 진 발코니의 대화", cast: ["카일", "리아"], style: "romance_fantasy", tags: ["로맨스"], ratio: S },
];

export const exampleImage = (picture: Pick<ExamplePicture, "id">) => `/ex-feed/${picture.id}.jpg`;

/** Responsive assets for feed cards; detail and hero keep their original images. */
export const exampleCardImage = (picture: Pick<ExamplePicture, "id" | "ratio">) => ({
  src: `/ex-feed/${picture.id}-400.webp`,
  srcSet: `/ex-feed/${picture.id}-400.webp 400w, /ex-feed/${picture.id}.webp ${picture.ratio === P ? 480 : 720}w`,
});

/** Square 96px picture for the 28px "같은 구도" marks on a card. */
export const exampleMarkImage = (picture: Pick<ExamplePicture, "id">) => `/ex-feed/${picture.id}-96.webp`;

/** Pictures drawn on a composition, first one first. */
export function picturesFor(key: string): ExamplePicture[] {
  return EXAMPLE_PICTURES.filter((picture) => picture.key === key);
}
