// Pages a visitor may open without signing in. proxy.ts enforces it; components/session-sync.tsx
// uses the same list to decide which open tabs must leave when the account signs out elsewhere.
//
// 포즈 편집과 캐릭터 화면은 공개하되 레퍼런스 업로드와 AI 생성은 로그인 후 허용한다.
// '/policy/**'는 환불 정책 등 법정 고지 문서라 반드시 비로그인 공개여야 한다 —
// www 랜딩 푸터에서 누구나 닿아야 하고, PG 심사도 계정 없이 확인한다.
// '/feed/{id}'는 공개 결과물 · 자세의 공유 링크라 비로그인도 볼 수 있다(검색 노출은 noindex로 막는다).
// '/creators/{id}'는 작가 공개 프로필(QA-10)로, 같은 이유로 공개하고 noindex로 둔다.
const PUBLIC_PREFIXES = ["/login", "/signup", "/auth", "/", "/workshop", "/characters", "/my-styles", "/policy", "/pricing", "/studio/new-rig", "/feed", "/creators"];

export function isPublicPath(path: string) {
  return path === "/charge" || PUBLIC_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}
