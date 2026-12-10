const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");

const pgLiteModule = process.env.PGLITE_MODULE || "@electric-sql/pglite";
const { PGlite } = require(pgLiteModule);
const migration = resolve(__dirname, "../supabase/migrations/20261210021500_tavue_account_profiles.sql");
const a = "11111111-1111-4111-a111-111111111111";
const b = "22222222-2222-4222-a222-222222222222";
const photo = "/9j/AA==";
async function run() {
  const db = new PGlite();
  const as = async (role, uid = "") => {
    await db.exec(`reset role; set request.jwt.claim.sub = '${uid}'; set role ${role};`);
  };
  const rows = async (sql, parameters) => (await db.query(sql, parameters)).rows;
  const fails = (sql, parameters, code) => assert.rejects(db.query(sql, parameters), { code });
  const table = "public.account_profiles";
  try {
    await db.exec(`
      create role anon nologin;
      create role authenticated nologin;
      create role service_role nologin bypassrls;
      create schema auth;
      create table auth.users (id uuid primary key);
      create function auth.uid() returns uuid language sql stable as
        $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      grant usage on schema auth to authenticated;
      grant execute on function auth.uid() to authenticated;
      alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
      insert into auth.users (id) values ('${a}'), ('${b}');
    `);
    await db.exec(readFileSync(migration, "utf8"));
    assert.equal((await rows(`select count(*)::int as count from ${table}`))[0].count, 0);

    await as("anon", a);
    await fails(`select * from ${table}`, undefined, "42501");
    await as("service_role");
    await fails(`select * from ${table}`, undefined, "42501");
    await as("authenticated");
    assert.deepEqual(await rows(`select user_id from ${table}`), []);
    await fails(`insert into ${table} (user_id) values ($1)`, [a], "42501");

    await as("authenticated", a);
    await fails(`insert into ${table} (user_id) values ($1)`, [b], "42501");
    await db.query(`insert into ${table} (user_id) values ($1)`, [a]);
    assert.deepEqual(await rows(`select * from ${table}`), [{
      user_id: a, nickname: "", phone: null, avatar_jpeg: null, avatar_set: false,
    }]);
    const upsert = `insert into ${table} (user_id,nickname,phone,avatar_jpeg,avatar_set)
      values ($1,$2,$3,$4,$5)
      on conflict (user_id) do update set
        user_id = excluded.user_id, nickname = excluded.nickname, phone = excluded.phone,
        avatar_jpeg = excluded.avatar_jpeg, avatar_set = excluded.avatar_set
      returning user_id,nickname,phone,avatar_jpeg,avatar_set`;
    assert.deepEqual(await rows(upsert, [a, "First", "+44123456789", photo, true]), [{
      user_id: a, nickname: "First", phone: "+44123456789", avatar_jpeg: photo, avatar_set: true,
    }]);
    await fails(upsert, [a, "x".repeat(41), null, null, false], "23514");
    await fails(upsert, [a, "First", "+44 1234", null, false], "23514");
    await fails(upsert, [a, "First", "12", null, false], "23514");
    await fails(upsert, [a, "First", "+" + "1".repeat(16), null, false], "23514");
    await fails(upsert, [a, "First", null, photo, false], "23514");
    await fails(upsert, [a, "First", null, "/9j/~A==", true], "23514");
    await fails(upsert, [a, "First", null, "/9j/A==", true], "23514");
    await fails(upsert, [a, "First", null, "/9j/" + "A".repeat(120000), true], "23514");
    await fails(`update ${table} set user_id = $1 where user_id = $2`, [b, a], "42501");
    await fails(`delete from ${table} where user_id = $1`, [a], "42501");

    await as("authenticated", b);
    assert.deepEqual(await rows(`select * from ${table}`), [], "a second account cannot read the first");
    assert.deepEqual(await rows(`update ${table} set nickname = 'x' where user_id = $1 returning user_id`, [a]), []);
    await fails(upsert, [a, "Second", null, null, true], "42501");
    await rows(upsert, [b, "Second", "1234567", null, true]);
    assert.deepEqual(await rows(`select user_id from ${table}`), [{ user_id: b }]);

    await as("authenticated", a);
    assert.deepEqual(await rows(upsert, [a, "First", null, null, true]), [{
      user_id: a, nickname: "First", phone: null, avatar_jpeg: null, avatar_set: true,
    }], "explicit avatar deletion stays distinct from untouched legacy");
    await as("postgres");
    await db.query("delete from auth.users where id = $1", [a]);
    assert.deepEqual(await rows(`select user_id from ${table}`), [{ user_id: b }]);
    console.log("OK: profile access grants, two-account isolation, validated upserts and auth-user cascade");
  } finally {
    await db.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
