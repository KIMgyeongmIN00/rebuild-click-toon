import type { Metadata } from "next";
import { buttonVariants } from "@/components/ui/button";

export const metadata: Metadata = {
  title: "페이지를 찾을 수 없어요",
  // Next가 404 응답에 noindex를 직접 넣는다. 루트에서 물려받은 값만 지운다.
  robots: null,
};

export default function NotFound() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center break-keep">
      <p className="font-bold text-accent">클릭툰 · 404</p>
      <h1 className="text-2xl font-bold tracking-tight">페이지를 찾을 수 없어요</h1>
      <p className="text-sm text-muted">주소가 잘못되었거나 삭제된 페이지예요.</p>
      {/* 두 호스트에서 각각 공개 루트를 다시 요청한다. */}
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      <a href="/" className={buttonVariants({ size: "lg", className: "mt-2 rounded-md" })}>클릭툰 홈으로</a>
    </main>
  );
}
