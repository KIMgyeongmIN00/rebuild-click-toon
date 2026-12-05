import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { hasRequiredAgreements } from "@/lib/legal/agreements";

// Next 16: middleware → proxy. 요청마다 Supabase 세션을 갱신하고, 비로그인 유저를
// 보호된 페이지에서 /login으로 보낸다. (API 라우트는 matcher에서 제외 — 워커 콜백 등은
// 자체 HMAC 인증, 유저 API는 라우트에서 세션 체크 — C3)
// 포즈 편집과 캐릭터 화면은 공개하되 레퍼런스 업로드와 AI 생성은 로그인 후 허용한다.
// API는 각각 서버에서 인증을 검증한다. 갤러리/마이페이지는 페이지에서 게이트.
// '/policy/**'는 환불 정책 등 법정 고지 문서라 반드시 비로그인 공개여야 한다 —
// 푸터에서 누구나 닿아야 하고, PG 심사도 계정 없이 확인한다.
// '/feed/{id}'는 공개 결과물 · 자세의 공유 링크라 비로그인도 볼 수 있다(검색 노출은 noindex로 막는다).
// '/creators/{id}'는 작가 공개 프로필(QA-10)로, 같은 이유로 공개하고 noindex로 둔다.
const PUBLIC_PREFIXES = ["/login", "/signup", "/auth", "/", "/workshop", "/characters", "/policy", "/pricing", "/studio/new-rig", "/feed", "/creators"];

export default async function proxy(req: NextRequest) {
  // Experimental JSON tooling is local-development only, including preview builds.
  if (process.env.NODE_ENV !== "development" && req.nextUrl.searchParams.has("poseDebug")) {
    return new NextResponse("Not Found", { status: 404 });
  }
  let res = NextResponse.next({ request: req });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => req.cookies.getAll(),
        setAll: (cookiesToSet) => {
          cookiesToSet.forEach(({ name, value }) => req.cookies.set(name, value));
          res = NextResponse.next({ request: req });
          cookiesToSet.forEach(({ name, value, options }) =>
            res.cookies.set(name, value, options),
          );
        },
      },
    },
  );

  // getUser()가 세션을 검증·갱신한다.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const path = req.nextUrl.pathname;
  const isPublic = path === "/charge" || PUBLIC_PREFIXES.some(
    (p) => path === p || path.startsWith(`${p}/`),
  );

  if (!user && !isPublic) {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }
  // Signed in without the required agreements (Google sign-in, or older accounts before the
  // age check): ask for them before anything else. Policies stay readable.
  if (user && !hasRequiredAgreements(user.user_metadata) && !path.startsWith("/auth") && !path.startsWith("/policy")) {
    const url = req.nextUrl.clone();
    url.pathname = "/auth/consent";
    url.search = `?next=${encodeURIComponent(path + req.nextUrl.search)}`;
    return NextResponse.redirect(url);
  }
  if (user && (path === "/login" || path === "/signup")) {
    const url = req.nextUrl.clone();
    url.pathname = "/";
    return NextResponse.redirect(url);
  }
  return res;
}

export const config = {
  // api / 정적 파일 / 확장자 있는 파일 제외 → 페이지 라우트에서만 실행
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|.*\\..*).*)"],
};
