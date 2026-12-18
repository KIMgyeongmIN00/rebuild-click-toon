// Cloudflare Worker entry (wrangler.jsonc `main`). Wraps the handler OpenNext builds so error
// reporting can start here once per isolate; see lib/observability/AGENTS.md.
// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- present only after `npm run cf:build`, so expect-error would fail then.
// @ts-ignore
import openNext from "./.open-next/worker.js";
import { withErrorReporting } from "./lib/observability/worker";

// OpenNext's Durable Objects must stay exported from the entry module.
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
export { DOQueueHandler, DOShardedTagCache, BucketCachePurge } from "./.open-next/worker.js";

export default withErrorReporting(openNext);
