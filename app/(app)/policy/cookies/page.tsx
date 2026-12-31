import type { Metadata } from "next";
import { PolicyDocument, type PolicySection } from "@/components/legal/policy-document";
import { BUSINESS } from "@/lib/legal/business";
import { getPolicyT } from "@/lib/i18n/server";
import type { Translate } from "@/lib/i18n/translate";
import { CookieSettingsButton } from "@/components/legal/cookie-settings-button";

export const metadata: Metadata = {
  title: { absolute: "쿠키 정책 | 클릭툰" },
  alternates: { canonical: "/policy/cookies" },
  description: "클릭툰이 쓰는 쿠키와 브라우저 저장소, 오류 수집, 동의와 거부 방법을 안내합니다.",
};

// 실제로 쓰는 쿠키 · 저장소가 바뀌면 이 표를 함께 고친다 (lib/analytics, lib/observability, components/cookie-consent).
const sections = (t: Translate): PolicySection[] => [
  {
    title: "1. 쿠키와 브라우저 저장소란",
    body: ["쿠키와 브라우저 저장소(localStorage)는 웹사이트가 이용자의 브라우저에 저장하는 작은 데이터입니다. 서비스는 로그인 유지 같은 꼭 필요한 기능과, 선택 항목인 이용 통계에만 사용합니다. 광고 쿠키는 쓰지 않습니다."],
  },
  {
    title: "2. 사용하는 항목",
    body: [{
      table: [
        ["종류", "이름(예)", "제공", "목적", "보관 기간"],
        ["필수", "sb-*-auth-token", "Supabase", "로그인 상태 유지", "로그아웃 또는 세션 만료까지"],
        ["필수", "clicktoon:* (localStorage)", "클릭툰", "작업 중인 장면, 화면 설정, 생성 진행 추적, 쿠키 선택 기록", "직접 지우거나 탈퇴할 때까지"],
        ["필수", "결제창 쿠키", "페이앱", "결제 진행(결제창 안에서만)", "결제대행사 정책에 따름"],
        ["통계(선택)", "mp_* (localStorage)", "Mixpanel", "기능 이용 통계(IP · 화면 녹화 미수집)", "최대 1년"],
        ["통계(선택)", "_ga, _ga_* (쿠키)", "Google Analytics", "방문 · 페이지 이용 통계", "최대 2년"],
        ["오류 수집(선택)", "저장하는 항목 없음", "Sentry", "브라우저 오류 확인과 수정(오류 문구 · 입력 내용 · 회원 정보 미수집)", "브라우저에 저장하지 않음(Sentry에서 최대 90일)"],
      ],
    }],
  },
  {
    title: "3. 동의와 거부",
    body: [
      "처음 방문하면 쿠키 안내 창을 보여 줍니다. 국외에서 접속한 이용자는 허용한 경우에만 통계와 브라우저 오류 수집을 사용합니다. 국내 이용자는 개인정보 처리방침에 따라 선택하기 전에도 통계와 오류 수집을 사용하며, 안내 창에서 '필수만'을 누르거나 아래 버튼으로 언제든지 끌 수 있습니다. 로그인한 상태에서 끄면 계정에 저장되어 같은 계정으로 접속한 다른 기기에도 적용되며, 다시 켜기 전까지 유지됩니다.",
      "서버에서 난 오류는 서비스 운영에 필요해 이 설정과 관계없이 수집하며, 회원 정보와 접속 IP는 포함하지 않습니다.",
      "필수 항목은 서비스 제공에 꼭 필요해 끌 수 없습니다. 브라우저 설정에서 모든 쿠키를 거부할 수 있으나 이 경우 로그인이 필요한 기능을 쓸 수 없습니다.",
    ],
  },
  {
    title: "4. 문의",
    body: [t("쿠키와 관련한 문의는 {0}로 보내 주세요.", BUSINESS.email)],
  },
];

export default async function CookiePolicyPage() {
  const t = await getPolicyT();
  return (
    <>
      <PolicyDocument title="쿠키 정책" sections={sections(t)} t={t} />
      <div className="mx-auto -mt-4 w-full max-w-3xl px-5 pb-12 sm:px-8"><CookieSettingsButton /></div>
    </>
  );
}
