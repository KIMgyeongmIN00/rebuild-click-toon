import type { Metadata } from "next";

export const metadata: Metadata = {
  title: { absolute: "이용약관 · 개인정보 안내 | 클릭툰" },
  alternates: { canonical: "/policy/terms" },
  description: "클릭툰 베타 서비스 이용약관과 개인정보 수집 · 이용 안내(임시)입니다.",
};

// TEMP (2026-11-23): placeholder terms for the temporary email sign-up. The
// planned sign-up flow (J1-J5) will bring reviewed terms; replace this then.
export default function TermsPage() {
  return (
    <main className="mx-auto w-full max-w-2xl space-y-8 px-5 py-10 sm:px-8 sm:py-12">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">이용약관 · 개인정보 안내</h1>
        <p className="mt-2 rounded-xl bg-[var(--surface-2)] px-3 py-2 text-xs text-[var(--muted)]">베타 기간 임시 안내예요. 정식 약관은 준비되는 대로 이 페이지에 게시하고, 바뀐 내용은 미리 알려 드릴게요.</p>
      </div>
      <section className="space-y-2">
        <h2 className="text-base font-semibold">이용약관</h2>
        <p className="text-sm leading-relaxed text-[var(--muted)]">클릭툰은 내 캐릭터와 3D 포즈로 그림을 만드는 서비스예요. 다른 사람의 권리를 침해하는 이미지(무단 사용한 사진·캐릭터, 불법 · 유해 콘텐츠)를 올리거나 만들지 말아 주세요. 이를 어긴 계정은 이용이 제한될 수 있어요. 만든 그림의 이용과 책임은 만든 사람에게 있어요.</p>
      </section>
      <section id="privacy" className="space-y-2">
        <h2 className="text-base font-semibold">개인정보 수집 · 이용</h2>
        <ul className="list-disc space-y-1 pl-5 text-sm leading-relaxed text-[var(--muted)]">
          <li>수집 항목: 이메일, 로그인 기록, 내가 만든 캐릭터 · 장면 · 그림</li>
          <li>이용 목적: 회원 식별과 로그인, 서비스 제공, 문의 응대</li>
          <li>보관 기간: 탈퇴할 때까지(법으로 보관해야 하는 기록은 그 기간까지)</li>
        </ul>
      </section>
      <section className="space-y-2">
        <h2 className="text-base font-semibold">사진 처리</h2>
        <p className="text-sm leading-relaxed text-[var(--muted)]">사진에서 자세 가져오기에 올린 사진의 처리 방식은 <a href="/policy/photo" className="underline underline-offset-2">사진 처리 안내</a>에서 확인할 수 있어요.</p>
      </section>
    </main>
  );
}
