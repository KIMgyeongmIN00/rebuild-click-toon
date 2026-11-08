import type { SupabaseClient } from "@supabase/supabase-js";
import { Character } from "@/types/character";
import { characterMetaSchema } from "@/types/character";
import { z } from "zod";

const snapshotCharacterSchema = z.object({
  id: z.uuid(),
  name: z.string().trim().min(1),
  ref_path: z.string().trim().min(1),
  meta: characterMetaSchema,
  deleted_at: z.iso.datetime({ offset: true }).nullable(),
});

type GenerationCharacter = z.infer<typeof snapshotCharacterSchema>;

/** New generations must use their original, ordered character inputs. */
export async function loadGenerationCharactersOrdered(
  sb: SupabaseClient,
  generation: { id: string; owner: string; input_snapshot_required?: boolean },
  ids: string[],
): Promise<Pick<GenerationCharacter, "id" | "name" | "ref_path" | "meta">[]> {
  if (generation.input_snapshot_required === false || generation.input_snapshot_required === undefined) {
    return loadCharactersOrdered(sb, ids);
  }
  if (generation.input_snapshot_required !== true) throw new Error("invalid snapshot requirement");
  const result = await sb.from("generation_policy_events")
    .select("character_snapshot")
    .eq("generation_id", generation.id)
    .eq("owner", generation.owner)
    .maybeSingle();
  if (result.error) throw result.error;
  if (!result.data) throw new Error("generation character snapshot missing");
  const parsed = z.array(snapshotCharacterSchema).min(1).safeParse(result.data.character_snapshot);
  if (!parsed.success || parsed.data.length !== ids.length ||
      parsed.data.some((character, i) => character.id !== ids[i]) ||
      new Set(ids).size !== ids.length) {
    throw new Error("invalid generation character snapshot");
  }
  return parsed.data;
}

/**
 * 캐릭터들을 **요청한 id 순서 그대로** 읽어 온다.
 *
 * Supabase의 .in()은 결과 순서를 보장하지 않는다. 이 순서가 곧 프롬프트의
 * [IMAGE 1..N] 번호이자 어댑터가 이미지를 싣는 순서라, 어긋나면 캐릭터가
 * 통째로 뒤바뀐 그림이 나온다. 반드시 재정렬할 것.
 */
export async function loadCharactersOrdered(
  sb: SupabaseClient,
  ids: string[],
): Promise<Character[]> {
  const res = await sb.from("characters").select("*").in("id", ids);
  if (res.error) throw res.error;
  const byId = new Map(
    (res.data ?? []).map((c) => [c.id as string, c as Character]),
  );
  return ids.map((id) => {
    const c = byId.get(id);
    if (!c) throw new Error(`character not found: ${id}`);
    return c;
  });
}
