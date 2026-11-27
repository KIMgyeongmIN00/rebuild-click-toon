#!/usr/bin/env bash
# Copies the four PayApp keys (and REBUILD_PAYAPP_TESTERS when set) from .env.rebuild.input
# into the Cloudflare Worker as secrets.
# Values are piped to wrangler and never printed. Usage: bash scripts/set-payapp-secrets.sh
set -euo pipefail
cd "$(dirname "$0")/.."
F=.env.rebuild.input
get() { grep -E "^$1=" "$F" | head -1 | cut -d= -f2- | sed -E "s/^[\"']|[\"']$//g"; }
export CLOUDFLARE_API_TOKEN="$(get REBUILD_CLOUDFLARE_ACCOUNT_API_TOKEN)"
export CLOUDFLARE_ACCOUNT_ID="$(get REBUILD_CLOUDFLARE_ACCOUNT_ID)"
for key in USERID LINKKEY LINKVAL REQUESTKEY; do
  value="$(get "REBUILD_PAYAPP_$key")"
  if [ -z "$value" ]; then echo "REBUILD_PAYAPP_$key is missing in $F" >&2; exit 1; fi
done
for key in USERID LINKKEY LINKVAL REQUESTKEY; do
  printf '%s' "$(get "REBUILD_PAYAPP_$key")" | npx wrangler secret put "PAYAPP_$key" >/dev/null
  echo "set PAYAPP_$key"
done
testers="$(get REBUILD_PAYAPP_TESTERS || true)"
if [ -n "$testers" ]; then
  printf '%s' "$testers" | npx wrangler secret put PAYAPP_TESTERS >/dev/null
  echo "set PAYAPP_TESTERS"
fi
echo "Done. Payments open only to PAYAPP_TESTERS accounts until PAYAPP_OPEN=all is set."
