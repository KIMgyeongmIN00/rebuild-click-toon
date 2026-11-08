/* eslint-disable @typescript-eslint/no-require-imports */
// 정적 검증만 수행한다. 실제 DB 동시성·격리·권한을 증명하지 않는다.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const root = path.resolve(__dirname, "..");
const source = fs.readFileSync(path.join(root, "supabase/migrations/0013_one_active_generation_per_user.sql"), "utf8").replace(/--[^\n]*/g, "").toLowerCase();

test("user lock precedes idempotency, active-slot check and insertion", () => {
  const lock = source.indexOf("pg_advisory_xact_lock");
  const idem = source.indexOf("if p_idempotency_key is not null");
  const active = source.indexOf("if exists (select 1 from public.generations");
  const enqueue = source.indexOf("return public.enqueue_generation");
  assert.ok(lock >= 0 && lock < idem && idem < active && active < enqueue);
  assert.match(source, /where idempotency_key = p_idempotency_key and owner = p_owner/);
  assert.match(source, /where owner = p_owner and status in \('queued', 'processing'\)/);
  assert.match(source, /raise exception 'generation_in_progress'/);
});

test("metered security-definer remains service-only", () => {
  assert.match(source, /security definer set search_path = public/);
  assert.match(source, /revoke execute on function public\.enqueue_metered_generation\([^;]+\) from public, anon, authenticated;/);
  assert.match(source, /grant execute on function public\.enqueue_metered_generation\([^;]+\) to service_role;/);
});
