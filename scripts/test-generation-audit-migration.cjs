/* eslint-disable @typescript-eslint/no-require-imports */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const sql = fs.readFileSync("supabase/migrations/0014_generation_audit.sql", "utf8").toLowerCase();

test("audit table is service-only and does not contain secrets or raw prompts", () => {
  assert.match(sql, /enable row level security/);
  assert.match(sql, /revoke all on public\.generation_provider_audit from public, anon, authenticated/);
  assert.match(sql, /grant select, insert on public\.generation_provider_audit to service_role/);
  const definition = sql.split("create table if not exists")[1].split(");")[0];
  assert.doesNotMatch(definition, /\b(api_key|prompt|raw_response|signed_url)\b/);
});

test("unreported usage is nullable, not zero-filled", () => {
  for (const field of ["input_text_tokens", "input_image_tokens", "output_text_tokens", "output_image_tokens", "total_tokens"]) {
    assert.match(sql, new RegExp(field + " bigint check"));
  }
});
