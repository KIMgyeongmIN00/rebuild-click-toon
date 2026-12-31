/* eslint-disable @typescript-eslint/no-require-imports */
// 0001 기준이다. 0038이 외래 키와 사용 조건을 바꾸며, 그 동작은 0038_shared_characters_verify.sql이 확인한다.
// 정적 계약 테스트: 실제 PostgreSQL 동시성·RLS·스토리지 검증을 대체하지 않는다.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const sql = read("supabase/bootstrap/0001_rebuild_beta.sql").toLowerCase();
const route = read("app/api/characters/[id]/route.ts");

test("soft deletion preserves generation records, objects and in-flight references", () => {
  assert.match(sql, /deleted_at timestamptz/);
  assert.match(sql, /create function public\.soft_delete_character/);
  assert.match(sql, /update public\.characters set deleted_at = now\(\)/);
  assert.match(sql, /references public\.characters\(id, owner\) deferrable initially deferred/g);
  assert.equal((sql.match(/references public\.characters\(id, owner\) deferrable initially deferred/g) ?? []).length, 2);
  const deletion = route.slice(route.indexOf("export async function DELETE"));
  assert.match(deletion, /rpc\("soft_delete_character"/);
  assert.doesNotMatch(deletion, /\.delete\(|\.remove\(/);
});

test("deletion and enqueue serialize by owner; only active characters may be enqueued", () => {
  const deletion = sql.slice(sql.indexOf("create function public.soft_delete_character"), sql.indexOf("create function public.enqueue_metered_generation"));
  const enqueue = sql.slice(sql.indexOf("create function public.enqueue_metered_generation"));
  for (const fn of [deletion, enqueue]) assert.match(fn, /pg_advisory_xact_lock\(pg_catalog\.hashtextextended\(p_owner::text, 0\)\)/);
  assert.match(enqueue, /c\.owner = p_owner and c\.deleted_at is null/);
  assert.match(sql, /revoke all on function public\.soft_delete_character\(uuid,uuid\) from public, anon, authenticated/);
});

test("user facing queries hide deleted characters but the gallery retains results", () => {
  for (const file of ["app/api/characters/route.ts", "app/api/characters/[id]/route.ts", "app/api/characters/[id]/adopt-concept/route.ts", "app/api/generate/route.ts"]) {
    assert.match(read(file), /\.is\("deleted_at", null\)/, file);
  }
  assert.match(read("app/api/generations/route.ts"), /c\.deleted_at \? "\(삭제됨\)" : c\.name/);
});
