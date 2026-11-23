"use client";

import type { CharacterMeta } from "@/types/character";
import { FRIENDLY, FriendlyError } from "@/lib/ui/friendly-error";
import { makeThumbnail } from "@/lib/image/thumbnail";
import { saveLocalCharacter, type LocalCharacter } from "@/lib/local/characters";

/** Starter characters offered when someone has none yet (W7). Images in public/examples. */
export const EXAMPLE_CHARACTERS: { id: string; name: string; image: string; meta: CharacterMeta }[] = [
  { id: "kai", name: "카일", image: "/examples/kai.jpg", meta: { gender: "male", proportions: {}, tags: ["예시"], mainConcept: "밝고 장난기 많은 대학생", outfit: "네이비 후드 집업, 흰 티셔츠, 베이지 카고 바지, 흰 운동화" } },
  { id: "ria", name: "리아", image: "/examples/ria.jpg", meta: { gender: "female", proportions: {}, tags: ["예시"], mainConcept: "차분하고 다정한 대학생", outfit: "크림색 니트 가디건, 하늘색 플리츠 스커트, 갈색 로퍼" } },
  { id: "haru", name: "하루", image: "/examples/haru.jpg", meta: { gender: "female", proportions: {}, tags: ["예시"], mainConcept: "활발한 육상부 고등학생", outfit: "빨간 트랙 재킷, 검은 반바지와 레깅스, 러닝화" } },
];
export type ExampleCharacter = (typeof EXAMPLE_CHARACTERS)[number];

/**
 * Makes a real character from an example so it can be assigned and
 * generated with: in the account when signed in, else in this browser.
 * Returns the server character id, or the local character.
 */
export async function createFromExample(example: ExampleCharacter, signedIn: boolean): Promise<{ id: string } | LocalCharacter> {
  const response = await fetch(example.image);
  if (!response.ok) throw new FriendlyError(FRIENDLY.characterSave);
  const blob = await response.blob();
  const front = new File([blob], `${example.id}.jpg`, { type: blob.type || "image/jpeg" });
  if (!signedIn) return saveLocalCharacter({ name: example.name, meta: example.meta, images: { front, extras: [] } });
  const form = new FormData();
  form.set("front", front);
  const thumb = await makeThumbnail(front).catch(() => null);
  if (thumb) form.set("thumb", thumb);
  form.set("name", example.name);
  form.set("meta", JSON.stringify(example.meta));
  const created = await fetch("/api/characters", { method: "POST", body: form });
  const json = await created.json().catch(() => ({}));
  if (!created.ok || !json.character?.id) throw new FriendlyError(FRIENDLY.characterSave);
  return { id: json.character.id as string };
}
