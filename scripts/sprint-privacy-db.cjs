/* eslint-disable @typescript-eslint/no-require-imports */
// Optional isolated adapter. Run with NODE_PATH pointing to an offline PGlite installation.
// It never opens a network connection. Vector geometry is stubbed to compare only authorization.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { PGlite } = require("@electric-sql/pglite");
const { pgcrypto } = require("@electric-sql/pglite/contrib/pgcrypto");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");
require.extensions[".ts"] = (mod, name) => mod._compile(ts.transpileModule(fs.readFileSync(name, "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, name);
const load = Module._load;
Module._load = function (name, ...args) {
  if (name === "./embedding") return {};
  return load.call(this, name.startsWith("@/") ? path.resolve(name.slice(2)) : name, ...args);
};
const { POSE_EXAMPLE_SEEDS } = require("../lib/pose/pose-example-seeds.ts");
const { poseTraits } = require("../lib/rag/pose-example-summary.ts");
const { selectPoseExamples, poseExamplesPrompt } = require("../lib/rag/pose-example-search.ts");
const root = "supabase/bootstrap/";
const db = new PGlite({ extensions: { pgcrypto } });
async function main() {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql as $$ select current_setting('fixture.owner', true)::uuid $$;
    create schema storage;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create schema if not exists extensions;
    create domain extensions.vector as text;
    create function extensions.vector_norm(extensions.vector) returns float language sql as $$ select 1.0 $$;
    create function extensions.vector_dims(extensions.vector) returns integer language sql as $$ select 1536 $$;
    create function extensions.distance(extensions.vector,extensions.vector) returns float language sql as $$ select 0.0 $$;
    create operator extensions.<=> (leftarg = extensions.vector, rightarg = extensions.vector, function = extensions.distance);
  `);
  for (const file of fs.readdirSync(root).filter(x => x.endsWith(".sql") && !x.includes("verify") && Number(x.slice(0,4)) <= 21).sort()) {
    if (/^(0011|0012|0014)/.test(file)) continue; // Legacy feed tables are not part of bootstrap 0001.
    if (file.startsWith("0013")) {
      await db.exec(`
        alter table public.generations add column visibility text default 'private';
        create table public.saved_poses(id uuid primary key default gen_random_uuid(), owner uuid, result_generation_id uuid,
          thumb_path text, visibility text, deleted_at timestamptz);
      `);
    }
    try {
      await db.exec(fs.readFileSync(root + file, "utf8")
        .replace("create extension if not exists vector with schema extensions;", "")
        .replaceAll("extensions.vector(1536)", "extensions.vector"));
    } catch (e) { throw Error(file + " " + e.message); }
  }
  const query = async (sql, values) => (await db.query(sql, values)).rows;
  const owner = "11111111-1111-4111-8111-111111111111";
  const stranger = "22222222-2222-4222-8222-222222222222";
  await db.exec(`
    grant usage on schema auth to authenticated;
    grant usage on schema extensions to service_role;
    insert into auth.users(id) values ('${owner}'),('${stranger}');
    insert into characters(id,owner,name,ref_path) select id,id,'fixture','fixture' from auth.users;
    set fixture.owner = '${owner}';
  `);
  for (const role of ["anon", "authenticated"]) {
    assert.deepEqual(await query(`select relname from pg_class where relnamespace='public'::regnamespace and relkind in ('r','v')
      and has_table_privilege($1,oid,'insert, update, delete')`, [role]), []);
    assert.deepEqual(await query(`select proname from pg_proc where pronamespace='public'::regnamespace
      and prosecdef and has_function_privilege($1,oid,'execute')`, [role]), []);
    await db.exec("set role " + role);
    for (const sql of ["delete from characters", "select credit_status(null)", "select * from visual_embedding_sources", "select * from pose_examples"]) {
      await assert.rejects(query(sql), { code: "42501" });
    }
    if (role === "authenticated") assert.deepEqual(await query("select owner from characters"), [{ owner }]);
    else await assert.rejects(query("select owner from characters"), { code: "42501" });
    await db.exec("reset role");
  }
  await db.exec("set role service_role");
  assert.equal((await query("select owner from characters")).length, 2);
  console.log("DB-01 PASS");

  const generation = n => query("select enqueue_metered_generation($1,'openai','{}',null,null,$2,$1,'pose',array[$1::uuid],null,false) as id", [owner, "unit" + n]);
  const photo = () => query("select reserve_reference_pose_analysis($1)", [owner]);
  for (let n = 1; n <= 3; n++) {
    await photo();
    const attempts = await Promise.allSettled([generation(n), generation(9)]);
    assert.equal(attempts.filter(a => a.status === "fulfilled").length, 1);
    assert.match(attempts.find(a => a.status === "rejected").reason.message, /GENERATION_IN_PROGRESS/);
    await query("update generations set status='done', result_path='fixture' where status='queued'");
  }
  await assert.rejects(generation(4), /HOURLY_GENERATION_LIMIT/);
  await assert.rejects(photo(), /HOURLY_REFERENCE_LIMIT/);
  await db.exec("reset role");
  for (const [table, n] of [["generations",3], ["job_outbox",3], ["reference_pose_policy_events",3], ["credit_ledger",3]]) {
    assert.equal((await query("select count(*)::int as n from " + table))[0].n, n);
  }
  console.log("LIMIT-01 PASS");

  const work = (await query("select id from generations order by id limit 1"))[0].id;

  // The functions the routes rely on for ownership: a stranger is refused, then the owner succeeds.
  const image = (await query(`insert into image_object_map(source_bucket,source_path,r2_key,content_type,byte_size,sha256,copy_state,verified_at)
    values ('refs','fixture','refs/' || gen_random_uuid() || '.png','image/png',1,repeat('a',64),'verified',now()) returning id`))[0].id;
  const rating = (await query("select create_photo_pose_feedback($1,false,'disabled',0) as id", [owner]))[0].id;
  await query("update characters set ref_path='stranger' where id=$1", [stranger]);
  const value = async (sql, values) => Object.values((await query(sql, values))[0])[0];
  await db.exec("set role service_role");
  for (const [viewer, own] of [[stranger, false], [owner, true]]) {
    assert.equal((await query("select id from private_image_source($1,$2)", [image, viewer])).length, own ? 1 : 0);
    assert.equal(await value("select get_generation_feedback($1,$2)", [viewer, work]) !== "not_found", own);
    assert.equal(await value("select set_generation_feedback($1,$2,'good')", [viewer, work]) !== "not_found", own);
    assert.equal(await value("select set_photo_pose_feedback($1,$2,'good')", [viewer, rating]) !== "not_found", own);
    const retry = query("select enqueue_quality_retry($1,$2,'unit')", [viewer, work]);
    if (own) await retry; else await assert.rejects(retry, /RETRY_NOT_FOUND/);
  }
  await assert.rejects(query("select enqueue_metered_generation($1,'openai','{}',null,null,'unit',$2,'pose',array[$1::uuid],null,false)", [owner, stranger]), /INVALID_CHARACTER_OWNER/);
  assert.equal(await value("select soft_delete_character($1,$2)", [owner, stranger]), false);
  assert.equal(await value("select soft_delete_character($1,$1)", [stranger]), true);
  await db.exec("reset role");
  await query("delete from generations where status='queued'");
  console.log("OWN-01 PASS");

  const pose = POSE_EXAMPLE_SEEDS.find(s => s.key === "preset:wave").pose;
  await db.exec(`
    insert into pose_examples(source_kind,seed_key,generation_id,figure_index,owner_id,rig_version,pose_contract,
      summary_version,summary,pose_signature,pose_json,embedding_model,embedding)
    values ('seed','preset:wave',null,null,null,'rig','pose',1,'fixture',repeat('a',64),'{"test":"seed"}','model','mock'),
           ('result',null,'${work}',0,'${owner}','rig','pose',1,'fixture',repeat('b',64),'{"test":"result"}','model','mock');
  `);
  await query("update pose_examples set pose_json=$1", [JSON.stringify(pose)]);
  async function check(viewer, expectedScope) {
    await db.exec("set role service_role");
    const rows = await query("select * from match_pose_examples('mock',$1,'model',1,'rig','pose',8)", [viewer]);
    const expected = ["seed:shared"];
    if (expectedScope) expected.push("result:" + expectedScope);
    assert.deepEqual(rows.map(r => r.source_kind + ":" + r.corpus).sort(), expected.sort());
    const adopted = selectPoseExamples(poseTraits(pose), rows);
    assert.deepEqual(adopted.map(r => r.sourceKind + ":" + r.corpus).sort(), expected);
    const modelPayload = poseExamplesPrompt(adopted.map(row => ({ ...row, person: 0 })));
    assert.equal(modelPayload.split("- close to person ").length - 1, expected.length);
    assert.ok(!modelPayload.includes(owner) && !modelPayload.includes(work));
    await db.exec("reset role");
  }
  await check(owner, "owner");
  await check(stranger, null);
  await db.exec("update generations set visibility='composition'");
  await check(stranger, "shared");
  await db.exec(`update generations set visibility='private';
    insert into saved_poses(owner,result_generation_id,visibility) values ('${owner}','${work}','with_image')`);
  await check(stranger, "shared");
  await db.exec("update saved_poses set deleted_at=now()");
  await check(stranger, null);
  await check(owner, "owner");
  await db.exec("delete from generations");
  await check(owner, null);
  await db.exec("delete from auth.users");
  await check(stranger, null);
  console.log("RAG-01 PASS");
}
main().catch(e => { console.error(e.message, e.where); process.exitCode = 1; }).finally(() => db.close());
