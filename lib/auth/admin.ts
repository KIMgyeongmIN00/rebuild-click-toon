/** app_metadata is controlled by Supabase administrators, unlike user_metadata. */
export function isAdmin(user: { app_metadata?: Record<string, unknown> } | null): boolean {
  return user?.app_metadata?.role === "clicktoon_admin";
}
