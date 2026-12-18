/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const source = (file) => fs.readFileSync(path.resolve(__dirname, "..", file), "utf8");

test("paid offer metadata follows the validated catalog and static home never quotes stale prices", () => {
  for (const file of ["app/(app)/page.tsx", "components/home/home-faq.tsx"]) {
    assert.doesNotMatch(source(file), /\bPLANS\b|\d+,\d{3}원|\d+크레딧/);
  }
  const pricing = source("app/(app)/pricing/page.tsx");
  assert.match(pricing, /catalog && enabled && <script type="application\/ld\+json"/);
  assert.match(pricing, /offers: catalog.plans.map/);
  assert.match(pricing, /price: plan.price/);
});

test("character and concept uploads use one MIME and size policy", () => {
  for (const file of ["app/api/characters/route.ts", "app/api/characters/from-concept/route.ts"]) {
    const text = source(file);
    assert.match(text, /from "@\/lib\/storage\/character-upload"/);
    assert.match(text, /!ALLOWED_MIME.includes\(f.type\)/);
    assert.match(text, /f.size > MAX_BYTES/);
  }
  const policy = source("lib/storage/character-upload.ts");
  assert.match(policy, /10 \* 1024 \* 1024/);
  assert.deepEqual(policy.match(/image\/[a-z]+/g), ["image/png", "image/jpeg", "image/webp"]);
});

test("dynamic credit guidance uses current costs and a failed sync logs no character data", () => {
  for (const file of ["app/(app)/characters/new/page.tsx", "components/account/usage-panel.tsx", "lib/ui/friendly-error.ts"]) {
    assert.doesNotMatch(source(file), /(?:10|20)크레딧/);
  }
  assert.match(source("app/(app)/characters/new/page.tsx"), /quota\.conceptCost/);
  assert.match(source("components/account/usage-panel.tsx"), /priceNote\(quota\)/);
  assert.doesNotMatch(source("lib/local/sync.ts"), /console\.error\([^\n]+, c\.id/);
});
