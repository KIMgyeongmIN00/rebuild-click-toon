import { NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/supabase/session";
import { REF_BUCKET, RESULT_BUCKET, serverSupabase } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const OWNER_FOLDER_BUCKETS = [RESULT_BUCKET, "renders", "pose-thumbs"];

async function removeFolder(bucket: string, folder: string) {
  const storage = serverSupabase().storage.from(bucket);
  for (let round = 0; round < 20; round++) {
    const { data, error } = await storage.list(folder, { limit: 1000 });
    if (error) throw new Error(`${bucket}: ${error.message}`);
    const files = (data ?? []).filter((item) => item.id).map((item) => `${folder}/${item.name}`);
    if (!files.length) return;
    const removed = await storage.remove(files);
    if (removed.error) throw new Error(`${bucket}: ${removed.error.message}`);
  }
}

/**
 * 회원 탈퇴 (개인정보 보호법 제36조, 이용약관 제4조). Removes the member's stored files, then
 * the account, which deletes their characters, works, saved poses, credits and plan. Payment
 * records stay for 5 years, detached from the account (migration 0008).
 */
export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const parsed = z.object({ confirm: z.literal("탈퇴"), acceptLoss: z.boolean().optional() }).strict().safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "확인 문구로 '탈퇴'를 입력해 주세요." }, { status: 400 });
  const sb = serverSupabase();

  const active = await sb.rpc("active_paid_order", { p_owner: user.id });
  if (active.data && !parsed.data.acceptLoss) {
    return NextResponse.json({ error: "이용 중인 이용권이 있어요. 탈퇴하면 남은 크레딧과 이용권이 사라져요. 환불을 원하면 먼저 요청해 주세요.", code: "ACTIVE_PASS" }, { status: 409 });
  }
  try {
    for (const bucket of OWNER_FOLDER_BUCKETS) await removeFolder(bucket, user.id);
    const [characters, assets] = await Promise.all([
      sb.from("characters").select("ref_path").eq("owner", user.id),
      sb.from("character_assets").select("path").eq("owner", user.id),
    ]);
    const refFolders = new Set([...(characters.data ?? []).map((row) => row.ref_path), ...(assets.data ?? []).map((row) => row.path)]
      .filter((path): path is string => typeof path === "string" && path.includes("/"))
      .map((path) => path.split("/")[0]));
    for (const folder of refFolders) await removeFolder(REF_BUCKET, folder);
  } catch (error) {
    console.error("[account/delete] storage", user.id, error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "저장된 파일을 지우지 못해 탈퇴를 멈췄어요. 잠시 후 다시 시도하거나 문의해 주세요." }, { status: 500 });
  }
  const { error } = await sb.auth.admin.deleteUser(user.id);
  if (error) {
    console.error("[account/delete] user", user.id, error.message);
    return NextResponse.json({ error: "탈퇴를 마치지 못했어요. 잠시 후 다시 시도하거나 문의해 주세요." }, { status: 500 });
  }
  console.info("[account/delete] done", user.id);
  return NextResponse.json({ ok: true });
}
