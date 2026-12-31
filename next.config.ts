import type { NextConfig } from "next";
import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";

// `next dev` has no Worker bindings; this gives it a local simulated R2 (CLICKTOON_IMAGES)
// from wrangler.jsonc so image storage works without Supabase Storage. `npm run dev:prod-images`
// connects the real bucket instead: what is uploaded, replaced or deleted there is so in production.
if (process.env.NODE_ENV === "development")
  void initOpenNextCloudflareForDev(process.env.DEV_IMAGES === "production" ? { configPath: "wrangler.prod-images.jsonc" } : undefined);

// Pages may not be shown inside another site (clickjacking). script-src and the other fetch
// directives are left out on purpose: PayApp's script and the 3D editor need their own review.
const SECURITY_HEADERS = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

// Browser source maps are built only for a build that reports errors. scripts/sentry-sourcemaps.cjs
// uploads them and removes them from the files that are deployed.
const reportsErrors = process.env.NEXT_PUBLIC_SENTRY_ENABLED === "true";

const nextConfig: NextConfig = {
  productionBrowserSourceMaps: reportsErrors,
  turbopack: { debugIds: reportsErrors },
  // API routes set their own: the image routes use a stricter Content-Security-Policy.
  headers: async () => [{ source: "/((?!api/).*)", headers: SECURITY_HEADERS }],
  // Public ingestion configuration, not an API secret. Explicit env values override
  // these defaults; only Vercel production collects analytics automatically.
  env: {
    NEXT_PUBLIC_MIXPANEL_TOKEN: process.env.NEXT_PUBLIC_MIXPANEL_TOKEN ?? "241a913b00508c200214be0fa6ecdfbf",
    NEXT_PUBLIC_MIXPANEL_REGION: process.env.NEXT_PUBLIC_MIXPANEL_REGION ?? "US",
    NEXT_PUBLIC_ANALYTICS_ENABLED: process.env.NEXT_PUBLIC_ANALYTICS_ENABLED ?? String(process.env.VERCEL_ENV === "production"),
    NEXT_PUBLIC_ANALYTICS_ENVIRONMENT: process.env.NEXT_PUBLIC_ANALYTICS_ENVIRONMENT ?? process.env.VERCEL_ENV ?? process.env.NODE_ENV ?? "development",
  },
};

export default nextConfig;
