import type { Metadata } from "next";
import { getPolicyT } from "@/lib/i18n/server";
import { TranslationNote } from "@/components/legal/policy-document";

export const metadata: Metadata = {
  title: { absolute: "사진 처리 안내 | 클릭툰" },
  alternates: { canonical: "/policy/photo" },
  description: "사진에서 자세 가져오기에 올린 사진을 어떻게 처리하는지에 대한 안내입니다.",
};

// TEMP (2026-11-23): the photo popup no longer asks for a checkbox; consent is
// meant to move into the sign-up terms (planned sign-up flow J3). Until then
// this page carries the full notice the popup used to show.
const SECTIONS: { title: string; body: string[] }[] = [
  { title: "어디에 쓰나요", body: ["올린 사진은 사진 속 인물의 자세와 카메라 구도를 추정하는 데에만 씁니다. 다른 용도로 쓰거나 다른 사람에게 보여 주지 않습니다."] },
  { title: "어디로 전송되나요", body: [
    "분석을 위해 사진이 클릭툰 서버를 거쳐 OpenAI로 전송됩니다. 전송된 사진에는 OpenAI의 데이터 처리 정책이 적용됩니다.",
    "전송 전에 브라우저에서 사진 크기를 줄이고, 위치 정보 같은 사진 정보(EXIF)를 지운 사본만 보냅니다.",
  ] },
  { title: "얼마나 보관하나요", body: ["올린 사진은 자세 추출에만 쓰이고 24시간 이내에 삭제됩니다. 분석 결과(자세 값)는 사진 없이 작업 중인 장면에만 남습니다."] },
  { title: "결과의 정확도", body: ["가려지거나 잘린 부위는 AI가 추론해 채우므로 실제 사진과 다를 수 있습니다. 적용한 뒤 캔버스에서 직접 고칠 수 있어요."] },
  { title: "올리기 전에 확인해 주세요", body: ["직접 찍었거나 사용할 권리가 있는 사진만 올려 주세요. 다른 사람의 얼굴이 담긴 사진은 그 사람의 동의를 받아 주세요."] },
];

export default async function PhotoPolicyPage() {
  const t = await getPolicyT();
  return (
    <main className="mx-auto w-full max-w-2xl px-5 py-10 sm:px-8 sm:py-12">
      <h1 className="text-2xl font-semibold tracking-tight">{t("사진 처리 안내")}</h1>
      <p className="mt-2 text-sm text-[var(--muted)]">{t("포즈 작업실의 “사진에서 자세 가져오기”에 올린 사진을 이렇게 처리해요.")}</p>
      <TranslationNote t={t} />
      <div className="mt-8 space-y-6">
        {SECTIONS.map((section) => (
          <section key={section.title} className="space-y-2">
            <h2 className="text-base font-semibold">{t(section.title)}</h2>
            {section.body.map((line) => <p key={line} className="text-sm leading-relaxed text-[var(--muted)]">{t(line)}</p>)}
          </section>
        ))}
      </div>
    </main>
  );
}
