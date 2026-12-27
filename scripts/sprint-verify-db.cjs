/* eslint-disable @typescript-eslint/no-require-imports */
// Optional local SQL verification. Only creates an in-memory database. No connection string.
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { PGlite } = require("@electric-sql/pglite");
const { pgcrypto } = require("@electric-sql/pglite/contrib/pgcrypto");
const applyFeedSchema = require("./isolated-feed-schema.cjs");

async function verify() {
  const dir = path.join(__dirname, "../supabase/bootstrap");
  const modules = fs.readdirSync(dir).filter((file) =>
    /^(000[1-9]|001[05]|002[2356789]|003[12])_.*\.sql$/.test(file) && !file.endsWith("_verify.sql")).sort();
  assert.equal(modules.length, 20);
  const read = (file) => fs.readFileSync(path.join(dir, file), "utf8");
  const notices = [];
  const db = new PGlite({ extensions: { pgcrypto } });
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create schema auth; create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql as $$ select null::uuid $$;
      create schema storage; create table storage.buckets(id text primary key, name text, public boolean);
      -- Only the columns account deletion reads; the real table comes from 0012.
      create table public.creator_profiles(user_id uuid primary key references auth.users(id) on delete cascade,
        public_id text, nickname text, avatar_path text, created_at timestamptz default now());`);
    // 0032 lowers the free count that the earlier verification files expect to be 10.
    for (const file of modules.filter((name) => name < "0032")) {
      await db.exec(read(file));
      if (file.startsWith("0001")) await applyFeedSchema(db);
    }
    for (const file of modules.filter((name) => name >= "0010")) {
      notices.length = 0;
      if (file.startsWith("0032")) await db.exec(read(file));
      const results = await db.exec(read(file.replace(".sql", "_verify.sql")), { onNotice: ({ message }) => notices.push(message) });
      const verified = notices.includes("VERIFY_OK") || results.some(({ rows }) =>
        rows.some((row) => Object.values(row).includes("VERIFY_OK")));
      assert.ok(verified, file + " verification did not signal success");
      console.log(file, "VERIFY_OK");
    }
  } finally {
    await db.close();
  }
}
verify().catch((error) => { console.error(error.message); process.exitCode = 1; });
