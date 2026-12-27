import Link from "next/link";
import { readServicePolicy } from "@/lib/server/service-policy";
import type { ServicePolicy } from "@/lib/service-policy";

/**
 * Plain answers to the questions people ask search engines and AI assistants
 * about 클릭툰. The same list feeds the FAQPage structured data on the home page.
 * Only /pricing reads and publishes live paid offers.
 */
export const homeFaq = ({ freeGenerations, freeReturnHours }: ServicePolicy) => [
  {
    q: "클릭툰은 어떤 서비스인가요?",
    a: "클릭툰은 그림을 못 그려도 원하는 자세의 캐릭터 장면을 만들 수 있는 AI 작화 도구입니다. 3D 마네킹으로 자세를 잡거나 사진에서 구도를 가져온 뒤, 등록한 내 캐릭터가 그 자세를 취한 한 장면을 AI가 그려 줍니다.",
  },
  {
    q: "어떻게 사용하나요?",
    a: "작업실에서 자세 목록을 고르거나 3D 마네킹의 관절을 직접 움직여 자세를 잡고, 사진을 올리면 그 속 인물의 구도를 가져올 수도 있습니다. 캐릭터 레퍼런스를 고르고 생성하면 같은 캐릭터가 그 자세를 취한 이미지가 만들어집니다.",
  },
  {
    q: "무료로 쓸 수 있나요?",
    a: `가입하면 무료 플랜이 적용되어 무료 생성 ${freeGenerations}회를 쓸 수 있습니다. 1회를 쓰면 그 1회는 쓴 시점에서 ${freeReturnHours}시간이 지나면 다시 채워집니다. 포즈 편집은 가입하지 않아도 할 수 있으며, AI 생성과 캐릭터 레퍼런스 등록은 가입 후 이용할 수 있습니다.`,
  },
  {
    q: "유료 요금제는 얼마인가요?",
    a: "유료 플랜은 자동 갱신 없는 1개월 이용권입니다. 요금제 페이지에서 부가세가 포함된 가격과 플랜별 크레딧, 포즈 이미지와 AI 컨셉아트 생성에 필요한 크레딧을 확인할 수 있습니다.",
  },
  {
    q: "내 캐릭터의 얼굴과 옷이 장면마다 유지되나요?",
    a: "캐릭터 레퍼런스 이미지를 등록해 두면 생성할 때마다 그 레퍼런스를 기준으로 그려, 장면이 바뀌어도 같은 캐릭터로 보이도록 합니다.",
  },
  {
    q: "누구에게 유용한가요?",
    a: "웹툰·인스타툰 작가, 장면 초안이 필요한 크리에이터, 캐릭터 자세 참고 자료가 필요한 사람에게 유용합니다. 원하는 자세를 직접 그리기 어려울 때 장면 초안을 빠르게 만들 수 있습니다.",
  },
];

export async function HomeFaq() {
  const items = homeFaq(await readServicePolicy());
  return (
    <section aria-labelledby="faq-title" className="space-y-4">
      <h2 id="faq-title" className="text-lg font-semibold">자주 묻는 질문</h2>
      <div className="divide-y divide-[var(--border)] rounded-2xl border border-[var(--border)] bg-[var(--surface)]">
        {items.map((item) => (
          <details key={item.q} className="group px-5 py-4">
            <summary className="cursor-pointer list-none text-sm font-medium marker:hidden">
              <h3 className="inline">{item.q}</h3>
            </summary>
            <p className="mt-2 text-sm leading-relaxed text-[var(--muted)]">{item.a}</p>
          </details>
        ))}
      </div>
      <p className="text-xs text-[var(--muted)]">
        요금과 무료 생성 · 크레딧은 <Link href="/pricing" className="underline underline-offset-2">요금제</Link>에서 자세히 볼 수 있어요.
      </p>
    </section>
  );
}
