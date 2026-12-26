/* eslint-disable @typescript-eslint/no-require-imports */
// The real feed tables (supabase/migrations 0015 and 0016) for the in-memory databases of
// sprint-verify-db.cjs and test-sprint-independent-accounting.cjs. Apply after bootstrap 0001.
// Hosted Supabase grants new public tables to the browser roles, so this does too: a table
// whose grants are never revoked then shows up in the checks.
const fs = require("node:fs");
const path = require("node:path");

const dir = path.join(__dirname, "..", "supabase", "migrations");
module.exports = async function applyFeedSchema(db) {
  await db.exec(`alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    create table storage.objects(bucket_id text, name text, owner uuid);
    create function storage.foldername(text) returns text[] language sql as $$ select string_to_array($1, '/') $$;`);
  for (const file of ["0015_saved_poses_and_feed.sql", "0016_public_results_and_feed.sql"])
    await db.exec(fs.readFileSync(path.join(dir, file), "utf8"));
};
