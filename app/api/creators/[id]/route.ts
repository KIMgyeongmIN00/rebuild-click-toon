import { NextRequest, NextResponse } from "next/server";
import { authorOf, creatorByPublicId } from "@/lib/server/creators";
import { creatorWorksCursor, creatorWorksPage } from "@/lib/server/feed";
import type { CreatorPage } from "@/lib/feed/creator";
import { FRIENDLY } from "@/lib/ui/friendly-error";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * A creator's public profile (QA-10): nickname, picture and one page of public works,
 * newest first (pass `next` as `before` for the next page). Open to signed-out visitors.
 * The answer never holds the email, the user id, private works, hidden prompts or characters.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" };
  const row = await creatorByPublicId(id);
  if (!row) return NextResponse.json({ error: FRIENDLY.creatorNotFound }, { status: 404, headers });
  const before = creatorWorksCursor(req.nextUrl.searchParams.get("before"));
  const page = await creatorWorksPage(row.user_id, before);
  if (!page) return NextResponse.json({ error: FRIENDLY.creatorWorks }, { status: 500, headers });
  const body: CreatorPage = { creator: authorOf(row), items: page.items, next: page.next };
  return NextResponse.json(body, { headers });
}
