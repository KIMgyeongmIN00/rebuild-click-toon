import { ALLOWED_MIME, MAX_BYTES } from "@/lib/storage/character-upload";
import { NextRequest, NextResponse } from "next/server";
import { nanoid } from "nanoid";
import {
  REF_BUCKET,
  serverSupabase,
} from "@/lib/supabase/server";
import { imageUrls, uploadImage } from "@/lib/storage/images";
import { hasRequiredAgreements } from "@/lib/legal/agreements";
import { getSessionUser } from "@/lib/supabase/session";
import { characterMetaSchema } from "@/types/character";
import { FRIENDLY } from "@/lib/ui/friendly-error";
import { logFailure } from "@/lib/server/log";
import { savedCharacters } from "@/lib/server/shared-characters";
import { settleDrafts } from "@/lib/server/character-drafts";
import { isPendingRef } from "@/lib/characters/concept-job";
import { isExampleImage } from "@/lib/characters/example-files";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function parseMeta(raw: string) {
  try {
    return characterMetaSchema.parse(JSON.parse(raw));
  } catch {
    return null;
  }
}

/** Mine first, then the ones I saved from other members. */
export async function GET() {
  try {
    const user = await getSessionUser();
    if (!user)
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    const sb = serverSupabase();
    const { data, error } = await sb
      .from("characters")
      .select("*")
      .eq("owner", user.id)
      .is("deleted_at", null)
      .order("created_at", { ascending: false });
    if (error) throw error;
    const rows = await settleDrafts(sb, user.id, data ?? []);
    const urls = await imageUrls(
      REF_BUCKET,
      rows.flatMap((row) => [row.ref_path, row.thumb_path]),
    );
    const items = rows.map((row) => ({
      ...row,
      pending: isPendingRef(row.ref_path),
      ref_url: urls.get(row.ref_path) ?? null,
      thumb_url: row.thumb_path ? urls.get(row.thumb_path) ?? null : null,
    }));
    return NextResponse.json({ items: [...items, ...await savedCharacters(sb, user.id)] });
  } catch (e) {
    logFailure("characters", e);
    return NextResponse.json(
      { error: FRIENDLY.internal },
      { status: 500 },
    );
  }
}

// 멀티 시점(정면/옆면/뒷면) + 추가자료 업로드로 캐릭터 생성.
// 하루 등록 횟수(service_policy.character_daily_limit)를 쓴다. 클릭툰 예시 캐릭터는 세지 않는다.
// FormData: front?, side?, back? (File), extra (File, 다중), thumb? (File), name, meta(JSON)
export async function POST(req: NextRequest) {
  let release: (() => Promise<void>) | null = null;
  try {
    const user = await getSessionUser();
    if (!user)
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    if (!hasRequiredAgreements(user.user_metadata)) return NextResponse.json({ error: FRIENDLY.agreementsRequired, code: "AGREEMENTS_REQUIRED" }, { status: 403 });

    const form = await req.formData();
    const name = String(form.get("name") ?? "").trim();
    const metaRaw = String(form.get("meta") ?? "{}");
    const thumb = form.get("thumb");

    const views: { kind: "front" | "side" | "back"; file: File }[] = [];
    for (const kind of ["front", "side", "back"] as const) {
      const f = form.get(kind);
      if (f instanceof File && f.size > 0) views.push({ kind, file: f });
    }
    const extras = form
      .getAll("extra")
      .filter((f): f is File => f instanceof File && f.size > 0);

    if (views.length === 0)
      return NextResponse.json(
        { error: FRIENDLY.characterImageRequired },
        { status: 400 },
      );
    if (!name)
      return NextResponse.json({ error: FRIENDLY.characterNameRequired }, { status: 400 });

    // 모든 파일 검증
    const allFiles = [
      ...views.map((v) => v.file),
      ...extras,
      ...(thumb instanceof File ? [thumb] : []),
    ];
    for (const f of allFiles) {
      if (!ALLOWED_MIME.includes(f.type))
        return NextResponse.json(
          { error: FRIENDLY.imageType },
          { status: 400 },
        );
      if (f.size > MAX_BYTES)
        return NextResponse.json(
          { error: FRIENDLY.imageTooLarge },
          { status: 400 },
        );
    }

    const meta = parseMeta(metaRaw);
    if (!meta) return NextResponse.json({ error: FRIENDLY.characterMeta }, { status: 400 });
    const sb = serverSupabase();

    const isExample = views.length === 1 && views[0].kind === "front" && extras.length === 0 && await isExampleImage(views[0].file);
    if (!isExample) {
      const reserved = await sb.rpc("reserve_character_registration", { p_owner: user.id });
      if (reserved.error?.message.includes("DAILY_CHARACTER_LIMIT"))
        return NextResponse.json({ error: FRIENDLY.characterDaily, code: "DAILY_CHARACTER_LIMIT" }, { status: 429 });
      if (reserved.error) throw reserved.error;
      release = async () => {
        const { error } = await sb.rpc("release_character_registration", { p_owner: user.id, p_started_at: reserved.data });
        if (error) logFailure("character registration release", error);
      };
    }

    const storagePrefix = nanoid(12); // 스토리지 경로용 (characters.id는 DB uuid)

    async function upload(file: File, label: string): Promise<string> {
      const path = `${storagePrefix}/${label}.${guessExt(file.type, file.name)}`;
      const buf = Buffer.from(await file.arrayBuffer());
      const up = await uploadImage(REF_BUCKET, path, buf, { contentType: file.type, upsert: false });
      if (up.error) throw up.error;
      return path;
    }

    // 업로드 → asset 메타 수집 (character_id는 insert 후 채움)
    const assets: { kind: string; path: string; sort: number }[] = [];
    const viewPaths = new Map<string, string>();
    for (const v of views) {
      const p = await upload(v.file, v.kind);
      viewPaths.set(v.kind, p);
      assets.push({ kind: v.kind, path: p, sort: 0 });
    }
    for (let i = 0; i < extras.length; i++) {
      const p = await upload(extras[i], `extra-${i}`);
      assets.push({ kind: "extra", path: p, sort: i });
    }

    // primary(생성 파이프라인이 쓰는 ref_path) = 정면 우선, 없으면 첫 시점
    const primaryPath = viewPaths.get("front") ?? viewPaths.get(views[0].kind)!;

    let thumbPath: string | null = null;
    if (thumb instanceof File && thumb.size > 0)
      thumbPath = await upload(thumb, "thumb");

    const insert = await sb
      .from("characters")
      .insert({
        name,
        ref_path: primaryPath,
        thumb_path: thumbPath,
        meta,
        owner: user.id,
      })
      .select("*")
      .single();
    if (insert.error) throw insert.error;
    release = null; // The character exists from here on.
    const characterId = insert.data.id as string;

    if (assets.length) {
      const rows = assets.map((a) => ({
        character_id: characterId,
        owner: user.id,
        ...a,
      }));
      const aRes = await sb.from("character_assets").insert(rows);
      if (aRes.error) throw aRes.error;
    }

    return NextResponse.json({ character: insert.data });
  } catch (e) {
    await release?.();
    logFailure("characters", e);
    return NextResponse.json(
      { error: FRIENDLY.internal },
      { status: 500 },
    );
  }
}

function guessExt(mime: string, filename?: string): string {
  if (mime.includes("png")) return "png";
  if (mime.includes("jpeg") || mime.includes("jpg")) return "jpg";
  if (mime.includes("webp")) return "webp";
  const m = /\.([a-z0-9]{2,5})$/i.exec(filename ?? "");
  return m ? m[1].toLowerCase() : "png";
}
