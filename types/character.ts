import { z } from "zod";
import type { PublicAuthor } from "@/lib/feed/creator";

/** The items of 캐릭터 만들기 (lib/characters/creation.ts). Stored: add keys, never rename them. */
export const CREATION_KEYS = ["gender", "age", "build", "height", "genre", "job", "hair", "hairColor", "face", "outfit", "props", "mood"] as const;
export type CreationKey = (typeof CREATION_KEYS)[number];
const creationChoiceSchema = z.object({
  /** Names picked from the lists. */
  picks: z.array(z.string().min(1).max(30)).max(20),
  /** Values typed under 기타, kept apart so frequent ones can join the lists. */
  custom: z.array(z.string().min(1).max(30)).max(10),
  detail: z.string().max(100).optional(),
});
const creationSchema = z.partialRecord(z.enum(CREATION_KEYS), creationChoiceSchema);
export type CreationChoice = z.infer<typeof creationChoiceSchema>;
export type Creation = z.infer<typeof creationSchema>;

export const characterMetaSchema = z.object({
  gender: z.enum(["male", "female", "nonbinary", "other"]).optional(),
  proportions: z
    .object({
      heads: z.number().min(2).max(12).optional(),
      build: z
        .enum(["slim", "athletic", "muscular", "plump", "custom"])
        .optional(),
      buildNotes: z.string().max(500).optional(),
    })
    .default({}),
  mainConcept: z.string().min(1).max(300),
  outfit: z.string().max(500).optional(),
  styleNotes: z.string().max(1000).optional(),
  tags: z.array(z.string().min(1).max(40)).max(20).default([]),
  /** Present on characters made from choices. */
  creation: creationSchema.optional(),
  creationNote: z.string().max(300).optional(),
});

export type CharacterMeta = z.infer<typeof characterMetaSchema>;

export type Character = {
  id: string;
  owner: string | null;
  name: string;
  ref_path: string;
  thumb_path: string | null;
  meta: CharacterMeta;
  created_at: string;
  updated_at: string;
};

export type CharacterWithUrls = Character & {
  /** Null while the picture is still being drawn (`pending`). */
  ref_url: string | null;
  thumb_url: string | null;
  pending?: boolean;
  /** Mine: whether other members may use it. Absent until bootstrap/0038 is applied. */
  visibility?: "private" | "shared";
  /** Another member's character. `maker` is null when the profile could not be read. */
  shared?: { maker: PublicAuthor | null; saved: boolean };
};

export type Generation = {
  id: string;
  character_id: string;
  provider: "google" | "openai";
  model: string;
  prompt: string;
  pose: unknown;
  result_path: string;
  created_at: string;
};

export type GenerationWithUrl = Generation & {
  result_url: string | null;
  /** Small list picture; null until the browser has made one. */
  thumb_url?: string | null;
};
