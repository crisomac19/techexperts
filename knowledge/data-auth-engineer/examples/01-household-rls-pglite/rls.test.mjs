// RLS tests for the household schema, run in PGlite (Postgres compiled to WASM, in-process).
// The real suite runs with `supabase test db` (pgTAP); this proves the policies themselves.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const here = (f) => readFileSync(new URL(f, import.meta.url), "utf8");
const A = "aaaaaaaa-0000-4000-8000-000000000001"; // member of household H1
const B = "bbbbbbbb-0000-4000-8000-000000000002"; // member of household H2
const PRO = "cccccccc-0000-4000-8000-000000000003"; // pro linked to one H1 chore
const H1 = "11111111-1111-4111-8111-111111111111";
const H2 = "22222222-2222-4222-8222-222222222222";
const C1 = "c1c1c1c1-0000-4000-8000-0000000000c1"; // H1, linked to PRO
const C2 = "c2c2c2c2-0000-4000-8000-0000000000c2"; // H1, not linked
let db;

// Run SQL as a signed-in user: role authenticated + that user's JWT sub, rolled back afterwards.
async function as(user, sql, params = []) {
  let out, err;
  await db.transaction(async (tx) => {
    await tx.exec(`set local role ${user ? "authenticated" : "anon"}`);
    if (user) await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);
    try { out = await tx.query(sql, params); } catch (e) { err = e; }
    await tx.rollback();
  });
  if (err) throw err;
  return out;
}

before(async () => {
  db = new PGlite();
  await db.exec(here("./supabase-stubs.sql"));
  await db.exec(here("./migration.sql"));
  // Seed as the superuser (like the secret key would).
  await db.exec(`
    insert into households values ('${H1}', 'Ana & Jo'), ('${H2}', 'The Lees');
    insert into household_members values ('${H1}', '${A}', 'owner'), ('${H2}', '${B}', 'owner');
    insert into chores (id, household_id, title) values
      ('${C1}', '${H1}', 'Clean gutters'), ('${C2}', '${H1}', 'Test smoke alarms');
    insert into jobs (chore_id, pro_id) values ('${C1}', '${PRO}');
    insert into storage.objects (bucket_id, name, owner_id) values
      ('chore-photos', 'household/${H1}/chore/${C1}/before.webp', '${A}');
  `);
});

test("every public table has RLS on", async () => {
  const { rows } = await db.query(
    "select relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and relkind = 'r' and not relrowsecurity");
  assert.deepEqual(rows, []);
});

test("household_members has an index leading with user_id", async () => {
  const { rows } = await db.query(
    "select indexdef from pg_indexes where tablename = 'household_members' and indexdef like '%(user_id)%'");
  assert.equal(rows.length, 1);
});

test("a member reads their household's chores; another household sees none", async () => {
  assert.equal((await as(A, "select id from chores")).rows.length, 2);
  assert.equal((await as(B, "select id from chores")).rows.length, 0);
  assert.equal((await as(B, "select id from households")).rows.map((r) => r.id).join(), H2);
});

test("a user can't add a chore to someone else's household", async () => {
  await assert.rejects(
    as(B, "insert into chores (household_id, title) values ($1, 'sneaky')", [H1]),
    (e) => e.code === "42501" && /row-level security/.test(e.message));
  const ok = await as(A, "insert into chores (household_id, title) values ($1, 'Bleed radiators') returning id", [H1]);
  assert.equal(ok.rows.length, 1);
});

test("updates and deletes from another household touch zero rows", async () => {
  assert.equal((await as(B, "update chores set done = true where id = $1", [C2])).affectedRows, 0);
  assert.equal((await as(B, "delete from chores where id = $1", [C2])).affectedRows, 0);
  assert.equal((await as(A, "update chores set done = true where id = $1", [C2])).affectedRows, 1);
});

test("a member can't move a chore into another household (with check)", async () => {
  await assert.rejects(as(A, "update chores set household_id = $1 where id = $2", [H2, C2]),
    (e) => e.code === "42501");
});

test("a pro sees only the linked chore and can't change it", async () => {
  const seen = await as(PRO, "select id from chores");
  assert.deepEqual(seen.rows.map((r) => r.id), [C1]);
  assert.equal((await as(PRO, "update chores set done = true where id = $1", [C1])).affectedRows, 0);
  assert.equal((await as(PRO, "select id from households")).rows.length, 0);
});

test("signed-out (anon) requests have no grant at all", async () => {
  await assert.rejects(as(null, "select * from chores"), (e) => e.code === "42501" && /permission denied/.test(e.message));
});

test("chore photos: members only, paths must match the household", async () => {
  const good = `household/${H1}/chore/${C2}/after.webp`;
  await as(A, "insert into storage.objects (bucket_id, name) values ('chore-photos', $1)", [good]);
  await assert.rejects(as(B, "insert into storage.objects (bucket_id, name) values ('chore-photos', $1)", [good]),
    (e) => e.code === "42501");
  // Malformed or other-shaped paths are refused rather than erroring.
  for (const bad of [`household/not-a-uuid/chore/x/a.webp`, `${H1}/a.webp`, `household/${H1}/a.webp`]) {
    await assert.rejects(as(A, "insert into storage.objects (bucket_id, name) values ('chore-photos', $1)", [bad]),
      (e) => e.code === "42501", bad);
  }
  assert.equal((await as(B, "select name from storage.objects")).rows.length, 0);
  assert.equal((await as(PRO, "select name from storage.objects")).rows.length, 0, "pros use signed URLs from a function");
  assert.equal((await as(A, "select name from storage.objects")).rows.length, 1);
  assert.equal((await as(B, "delete from storage.objects")).affectedRows, 0);
});
