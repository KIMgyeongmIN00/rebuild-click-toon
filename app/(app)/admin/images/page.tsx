import { notFound } from "next/navigation";
import { isAdmin } from "@/lib/auth/admin";
import { getSessionUser } from "@/lib/supabase/session";
import { ImageLibrary } from "./image-library";

export const dynamic = "force-dynamic";
export const metadata = { title: "이미지" };

export default async function AdminImagesPage() {
  if (!isAdmin(await getSessionUser())) notFound();
  return (
    <main className="mx-auto min-w-0 max-w-6xl space-y-6 px-4 py-6 sm:px-6">
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">이미지</h1>
        <p className="text-sm text-[var(--muted)]">저장소에 있는 모든 이미지를 최신순으로 보고 원본 파일로 내려받아요. 회원의 비공개 이미지도 들어 있으니 밖으로 공유하지 마세요.</p>
      </header>
      <ImageLibrary />
    </main>
  );
}
