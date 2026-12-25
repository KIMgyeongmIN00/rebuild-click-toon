import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { hasRequiredAgreements } from "@/lib/legal/agreements";
import { getSessionUser } from "@/lib/supabase/session";
import { serverSupabase } from "@/lib/supabase/server";
import { cleanPayload } from "@/lib/server/saved-poses";
import { FRIENDLY } from "@/lib/ui/friendly-error";
import { logFailure } from "@/lib/server/log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const itemSchema = z.object({ name: z.string().trim().min(1).max(40), scope: z.enum(["scene", "figure", "camera"]), tags: z.array(z.string()).max(8).default([]), createdAt: z.number().optional() }).passthrough();

/**
 * Moves browser saves into my account after sign-in (W14). Items that do not
 * validate are skipped; all become private. Returns how many moved.
 */
export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!hasRequiredAgreements(user.user_metadata)) return NextResponse.json({ error: FRIENDLY.agreementsRequired, code: "AGREEMENTS_REQUIRED" }, { status: 403 });
  const body = await req.json().catch(() => null);
  const items = z.array(z.unknown()).max(100).safeParse(body?.items);
  if (!items.success) return NextResponse.json({ error: FRIENDLY.poseSaveRead }, { status: 400 });
  const rows = items.data.flatMap((raw) => {
    const item = itemSchema.safeParse(raw);
    if (!item.success) return [];
    const { name, scope, tags, createdAt, id: _id, visibility: _v, thumbUrl: _t, collectionId: _c, resultGenerationId: _r, ...rest } = item.data as Record<string, unknown> & z.infer<typeof itemSchema>;
    void _id; void _v; void _t; void _c; void _r;
    const data = cleanPayload(scope, rest);
    if (!data) return [];
    const at = typeof createdAt === "number" && Number.isFinite(createdAt) ? new Date(createdAt).toISOString() : undefined;
    return [{ owner: user.id, name, scope, data, tags: tags.filter((tag) => typeof tag === "string" && tag.trim()).slice(0, 8).map((tag) => String(tag).slice(0, 20)), visibility: "private", ...(at ? { created_at: at } : {}) }];
  });
  if (!rows.length) return NextResponse.json({ moved: 0 });
  const { error } = await serverSupabase().from("saved_poses").insert(rows);
  if (error) {
    logFailure("saved-poses import", error);
    return NextResponse.json({ error: FRIENDLY.poseImportFailed }, { status: 500 });
  }
  return NextResponse.json({ moved: rows.length });
}
