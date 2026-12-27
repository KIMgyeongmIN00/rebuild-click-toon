import type { Metadata } from "next";
import { AdminNav } from "./admin-nav";
import { isAdmin } from "@/lib/auth/admin";
import { getSessionUser } from "@/lib/supabase/session";

// 계정·결제·관리·내부 도구 화면은 검색 결과에 노출하지 않는다.
export const metadata: Metadata = { robots: { index: false, follow: false } };

/** The menu is for administrators only; every page still checks for itself and answers 404. */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  return <>{isAdmin(await getSessionUser()) && <AdminNav />}{children}</>;
}
