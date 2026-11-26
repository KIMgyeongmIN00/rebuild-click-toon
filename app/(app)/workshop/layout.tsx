import type { Metadata } from "next";
import { pageOpenGraph } from "@/lib/seo/site";

const TITLE = "포즈 작업실 - 3D 마네킹으로 자세 잡고 AI로 그리기";
const DESCRIPTION =
  "3D 마네킹의 관절을 움직이거나 자세 목록·사진에서 구도를 가져와, 내 캐릭터가 그 자세를 취한 장면을 AI로 생성하는 클릭툰 작업실입니다. 포즈 편집은 가입 없이 쓸 수 있습니다.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/workshop" },
  openGraph: pageOpenGraph("/workshop", TITLE, DESCRIPTION),
};

export default function WorkshopLayout({ children }: { children: React.ReactNode }) {
  return children;
}
