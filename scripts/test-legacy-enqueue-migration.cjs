/* eslint-disable @typescript-eslint/no-require-imports */
// 정적 회귀 검사. 실제 PostgreSQL 권한, 적용 성공 또는 전체 스키마 안전성을 증명하지 않는다.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const sql = read("supabase/migrations/0012_secure_legacy_enqueue_overload.sql")
  .replace(/--[^\n]*/g, "")
  .replace(/\s+/g, " ")
  .trim().toLowerCase();
const legacy = "public.enqueue_generation(uuid, text, jsonb, text, text, text, uuid)";

test("0002 defines the legacy seven-argument security-definer overload", () => {
  const source = read("supabase/migrations/0002_async_generations.sql");
  const definition = source.match(/create or replace function public\.enqueue_generation\(([\s\S]*?)\) returns uuid[\s\S]*?\$\$;/i);
  assert.ok(definition);
  assert.equal(definition[1].split(",").length, 7);
  assert.match(definition[0], /security definer/i);
});

test("migration revokes every public-facing role and preserves service role for only that signature", () => {
  assert.equal(sql, `revoke execute on function ${legacy} from public, anon, authenticated; grant execute on function ${legacy} to service_role;`);
});

test("application generation entry points use the metered RPC, not the legacy overload", () => {
  for (const file of ["app/api/generate/route.ts", "app/api/characters/from-concept/route.ts"]) {
    const source = read(file);
    assert.match(source, /\.rpc\(["']enqueue_metered_generation["']/);
    assert.doesNotMatch(source, /\.rpc\(["']enqueue_generation["']/);
  }
  const metered = read("supabase/migrations/0011_review_plan_uses.sql");
  assert.match(metered, /public\.enqueue_generation\(p_character_id, p_provider, p_pose, p_render_path,\s*p_extra_prompt, p_idempotency_key, p_owner, v_cost, p_kind, p_character_ids, p_figure_layout\)/);
});
