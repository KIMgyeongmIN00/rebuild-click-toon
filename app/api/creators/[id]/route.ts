import { NextRequest, NextResponse } from "next/server";
import { authorOf, creatorByPublicId } from "@/lib/server/creators";
import { creatorWorksPage, cursorTime } from "@/lib/server/feed";
import type { CreatorPage } from "@/lib/feed/creator";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * A creator's public profile (QA-10): nickname, picture and one page of public works,
 * newest first (`?before=<time>` for the next page). Open to signed-out visitors.
 * The answer never holds the email, the user id, private works, hidden prompts or characters.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" };
  const row = await creatorByPublicId(id);
  if (!row) return NextResponse.json({ error: "찾을 수 없는 작가예요." }, { status: 404, headers });
  // Passed as sent (microseconds kept) when it is an ISO time like the `next` we hand out;
  // anything else ("2026", junk) starts from the newest instead of failing in Postgres.
  const beforeAt = cursorTime(req.nextUrl.searchParams.get("before"));
  const page = await creatorWorksPage(row.user_id, beforeAt);
  if (!page) return NextResponse.json({ error: "작품을 불러오지 못했어요." }, { status: 500, headers });
  const body: CreatorPage = { creator: authorOf(row), items: page.items, next: page.next };
  return NextResponse.json(body, { headers });
}
