// Two-user RLS, RPC and storage tests for the v2 job board (migrations 20261209100000, 100100, 100200).
// Runs the real migration files on PGlite (Postgres 17 in WebAssembly) on the shared Supabase emulation in tests/db/ (roles, worst-case default privileges, auth, storage).
// Run: node --test supabase/tests/job-board.test.mjs
// Every deny test sits next to its allow test. Not covered here (needs a real project or a second connection):
// true concurrency (two taps at once), the real storage and auth schemas, PostgREST role switching.
import { describe, test, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { createDb } from "../../tests/db/harness.mjs"; // the one Supabase emulation (tests/db/supabase-emulation.sql)

const read = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8");
const MIGRATIONS = [
  "../migrations/20261209100000_households.sql",
  "../migrations/20261209100100_chores.sql",
  "../migrations/20261209100200_chore_photos_storage.sql",
];
const A = "aaaaaaaa-0000-4000-8000-00000000000a"; // owner of H1, creates most chores
const B = "bbbbbbbb-0000-4000-8000-00000000000b"; // member of H1 (joined by invite)
const C = "cccccccc-0000-4000-8000-00000000000c"; // owner of H2 (another household)
const D = "dddddddd-0000-4000-8000-00000000000d"; // third member of H1
const E = "eeeeeeee-0000-4000-8000-00000000000e"; // signed in, no household
const ALL_USERS = [A, B, C, D, E];

async function freshDb() {
  const db = (await createDb({ migrations: false })).pg;
  for (const m of MIGRATIONS) await db.exec(read(m));
  for (const u of ALL_USERS) await db.query("insert into auth.users (id, email) values ($1, $2)", [u, `${u}@example.test`]);
  return db;
}

// Run SQL as a signed-in user (role authenticated + that user's sub) and commit. A failing statement rolls back.
function runner(db) {
  return async function q(user, sql, params = []) {
    return db.transaction(async (tx) => {
      await tx.exec(`set local role ${user ? "authenticated" : "anon"}`);
      if (user) await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);
      return tx.query(sql, params);
    });
  };
}

// Call an RPC with named arguments. Returns the first row (or null).
function rpcRunner(q) {
  return async function rpc(user, fn, args = {}) {
    const keys = Object.keys(args);
    const sql = `select * from public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")})`;
    const res = await q(user, sql, keys.map((k) => args[k]));
    return res.rows[0] ?? null;
  };
}

// Expect a Postgres error with this exact message (our fixed codes) and optionally this SQLSTATE.
async function denied(promise, message, code) {
  await assert.rejects(promise, (e) => {
    assert.equal(e.message, message);
    if (code) assert.equal(e.code, code);
    return true;
  });
}
const rlsDenied = (promise) => assert.rejects(promise, (e) => e.code === "42501");

// A household with A (owner), B and D (members), and a second household H2 owned by C. E has none.
async function world() {
  const db = await freshDb();
  const q = runner(db);
  const rpc = rpcRunner(q);
  const h1 = (await rpc(A, "create_household", { p_name: "Ana & Ben", p_timezone: "UTC", p_display_name: "Ana" })).create_household;
  const h2 = (await rpc(C, "create_household", { p_name: "The Lees", p_timezone: "UTC", p_display_name: "Cy" })).create_household;
  for (const [u, name] of [[B, "Ben"], [D, "Dee"]]) {
    const inv = await rpc(A, "create_invite", { p_household_id: h1 });
    const r = (await rpc(u, "redeem_invite", { p_code: inv.code, p_display_name: name })).redeem_invite;
    assert.equal(r.ok, true);
  }
  const chore = async (user, over = {}) =>
    rpc(user, "create_chore", { p_household_id: h1, p_title: "Clean gutters", ...over });
  const putObject = (user, path) =>
    q(user, "insert into storage.objects (bucket_id, name) values ('chore-photos', $1)", [path]);
  const photoPath = (h, c, ext = "webp") => `household/${h}/chore/${c}/${randomUUID()}.${ext}`;
  // A chore in an exact status, inserted as the superuser (the matrix tests every status without walking there).
  const choreInStatus = async (status, { assignee = A, household = h1, createdBy = A } = {}) => {
    const id = randomUUID();
    await db.query(
      "insert into public.chores (id, household_id, title, status, created_by, assignee_id) values ($1,$2,'Matrix',$3,$4,$5)",
      [id, household, status, createdBy, assignee]);
    return id;
  };
  return { db, q, rpc, h1, h2, chore, putObject, photoPath, choreInStatus };
}

const FUNCTIONS_PUBLIC = [
  "create_household(text, text, text)", "set_display_name(uuid, text)", "create_invite(uuid)", "revoke_invite(uuid)",
  "redeem_invite(text, text)", "leave_household(uuid)", "remove_member(uuid, uuid)",
  "create_chore(uuid, text, uuid, text, text, text, text, date, text, int, uuid)",
  "update_chore(uuid, text, text, text, text, text, date, text, int)", "claim_chore(uuid)", "assign_chore(uuid, uuid)",
  "start_chore(uuid)", "complete_chore(uuid, text, text)", "verify_chore(uuid)", "reopen_chore(uuid, text)",
  "mark_needs_pro(uuid)", "cancel_chore(uuid)", "add_chore_photo(uuid, text, text)",
];

describe("hardening: grants, RLS, definer functions", () => {
  let w;
  before(async () => { w = await world(); });

  test("every table in public and private.invite_attempts has RLS on", async () => {
    const { rows } = await w.db.query(`select n.nspname || '.' || c.relname as t from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where c.relkind = 'r' and not c.relrowsecurity and (n.nspname = 'public' or (n.nspname = 'private'))`);
    assert.deepEqual(rows, []);
  });

  test("every security definer function pins search_path to empty", async () => {
    const { rows } = await w.db.query(`select p.proname, p.proconfig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where p.prosecdef and n.nspname in ('public', 'private')`);
    assert.ok(rows.length >= 20, "found the definer functions");
    for (const r of rows) assert.ok((r.proconfig ?? []).includes('search_path=""'), `${r.proname} has search_path ''`);
  });

  test("anon cannot execute any RPC; authenticated can", async () => {
    for (const sig of FUNCTIONS_PUBLIC) {
      const { rows } = await w.db.query(
        `select has_function_privilege('anon', 'public.${sig}', 'execute') as anon,
                has_function_privilege('authenticated', 'public.${sig}', 'execute') as authed,
                has_function_privilege('public', 'public.${sig}', 'execute') as pub`);
      assert.deepEqual(rows[0], { anon: false, authed: true, pub: false }, sig);
    }
  });

  test("private helpers that must not be callable are not granted to clients", async () => {
    for (const sig of ["private.chore_for_update(uuid)", "private.detach_member(uuid, uuid)", "private.new_invite_code()",
      "private.photo_object_ok(text, uuid)", "private.next_due_on(date, text, int, date)"]) {
      const { rows } = await w.db.query(
        `select has_function_privilege('authenticated', '${sig}', 'execute') as a, has_function_privilege('anon', '${sig}', 'execute') as n`);
      assert.deepEqual(rows[0], { a: false, n: false }, sig);
    }
  });

  test("clients hold no insert, update or delete on any job-board table or view", async () => {
    for (const t of ["households", "household_members", "household_invites", "chores", "chore_photos", "chore_events", "chore_board", "household_fair_share", "my_household"]) {
      for (const priv of ["insert", "update", "delete"]) {
        const { rows } = await w.db.query("select has_table_privilege('authenticated', $1, $2) as ok", [`public.${t}`, priv]);
        assert.equal(rows[0].ok, false, `${t} ${priv}`);
      }
      const anon = await w.db.query("select has_table_privilege('anon', $1, 'select') as ok", [`public.${t}`]);
      assert.equal(anon.rows[0].ok, false, `${t} anon select`);
    }
  });

  test("direct writes by a signed-in member are refused (insert, update, delete)", async () => {
    await rlsDenied(w.q(A, "insert into households (name) values ('x')"));
    await rlsDenied(w.q(A, "insert into household_members (household_id, user_id, display_name) values ($1, $2, 'x')", [w.h1, E]));
    await rlsDenied(w.q(A, "insert into chores (household_id, title) values ($1, 'x')", [w.h1]));
    await rlsDenied(w.q(A, "update chores set title = 'x'"));
    await rlsDenied(w.q(A, "delete from chores"));
    await rlsDenied(w.q(A, "update household_members set role = 'owner'"));
    await rlsDenied(w.q(A, "insert into chore_photos (chore_id, household_id, kind, storage_path) values ($1, $2, 'before', 'x')", [randomUUID(), w.h1]));
  });

  test("signed-out requests have no access at all", async () => {
    await rlsDenied(w.q(null, "select * from chores"));
    await rlsDenied(w.q(null, "select * from households"));
    await rlsDenied(w.q(null, "select * from public.create_household('x','UTC','x')"));
    await rlsDenied(w.q(null, "select * from public.redeem_invite('AAAAA-AAAAA','x')"));
  });

  test("the invite hash column cannot be read by a client, the rest can", async () => {
    await w.rpc(A, "create_invite", { p_household_id: w.h1 });
    await rlsDenied(w.q(A, "select code_hash from household_invites"));
    await rlsDenied(w.q(A, "select * from household_invites"));
    const ok = await w.q(A, "select id, expires_at, used_at, revoked_at from household_invites");
    assert.ok(ok.rows.length >= 1);
  });
});

describe("two-household isolation", () => {
  let w, choreId, photoId;
  before(async () => {
    w = await world();
    choreId = (await w.chore(A)).id;
    const path = w.photoPath(w.h1, choreId);
    await w.putObject(A, path);
    photoId = await w.rpc(A, "add_chore_photo", { p_id: choreId, p_kind: "before", p_photo_path: path });
    await w.rpc(C, "create_chore", { p_household_id: w.h2, p_title: "Other house" });
  });

  test("members see their household, its members, chores, photos, invites and board rows", async () => {
    assert.equal((await w.q(B, "select id from households")).rows.map((r) => r.id).join(), w.h1);
    assert.equal((await w.q(B, "select user_id from household_members")).rows.length, 3);
    assert.equal((await w.q(B, "select id from chores")).rows.length, 1);
    assert.equal((await w.q(B, "select id from chore_board")).rows.length, 1);
    assert.equal((await w.q(B, "select id from chore_photos")).rows.length, 1);
    assert.ok((await w.q(B, "select id from household_invites")).rows.length >= 1);
    assert.equal((await w.q(B, "select user_id from household_fair_share")).rows.length, 3);
  });

  test("another household sees none of it", async () => {
    assert.equal((await w.q(C, "select id from households")).rows.map((r) => r.id).join(), w.h2);
    assert.equal((await w.q(C, "select user_id from household_members")).rows.length, 1);
    assert.deepEqual((await w.q(C, "select title from chores")).rows.map((r) => r.title), ["Other house"]);
    assert.deepEqual((await w.q(C, "select title from chore_board")).rows.map((r) => r.title), ["Other house"]);
    assert.equal((await w.q(C, "select id from chore_photos")).rows.length, 0);
    assert.equal((await w.q(C, "select id from household_invites")).rows.length, 0);
    assert.equal((await w.q(C, "select user_id from household_fair_share")).rows.length, 1);
    assert.equal((await w.q(E, "select id from households")).rows.length, 0);
    assert.equal((await w.q(E, "select id from chores")).rows.length, 0);
  });

  test("every chore RPC answers not_found for another household's chore (no existence oracle)", async () => {
    const calls = [
      ["claim_chore", {}], ["assign_chore", { p_assignee_id: C }], ["start_chore", {}], ["verify_chore", {}],
      ["reopen_chore", { p_reason: "no" }], ["mark_needs_pro", {}], ["cancel_chore", {}],
      ["complete_chore", { p_photo_path: w.photoPath(w.h1, choreId) }],
      ["add_chore_photo", { p_kind: "before", p_photo_path: w.photoPath(w.h1, choreId) }],
      ["update_chore", { p_title: "x", p_category: "other", p_severity: "normal" }],
    ];
    for (const user of [C, E]) {
      for (const [fn, args] of calls) await denied(w.rpc(user, fn, { p_id: choreId, ...args }), "not_found", "P0002");
      await denied(w.rpc(user, "claim_chore", { p_id: randomUUID() }), "not_found", "P0002"); // missing looks the same
    }
  });

  test("a non-member cannot create a chore, invite, rename themselves or leave another household", async () => {
    await denied(w.rpc(C, "create_chore", { p_household_id: w.h1, p_title: "sneaky" }), "not_found");
    await denied(w.rpc(C, "create_invite", { p_household_id: w.h1 }), "not_found");
    await denied(w.rpc(C, "revoke_invite", { p_household_id: w.h1 }), "not_found");
    await denied(w.rpc(C, "set_display_name", { p_household_id: w.h1, p_name: "x" }), "not_found");
    await denied(w.rpc(C, "leave_household", { p_household_id: w.h1 }), "not_found");
    await denied(w.rpc(C, "remove_member", { p_household_id: w.h1, p_user_id: B }), "not_found");
  });

  test("a chore cannot be assigned to someone outside its household", async () => {
    await denied(w.rpc(A, "assign_chore", { p_id: choreId, p_assignee_id: C }), "bad_input");
    await denied(w.rpc(A, "create_chore", { p_household_id: w.h1, p_title: "x", p_assignee_id: C }), "bad_input");
  });

  test("a photo row cannot point at a chore of another household (composite key)", async () => {
    await assert.rejects(
      w.db.query("insert into chore_photos (chore_id, household_id, kind, storage_path) values ($1, $2, 'before', $3)",
        [choreId, w.h2, w.photoPath(w.h2, choreId)]),
      (e) => e.code === "23503");
    assert.ok(photoId);
  });
});

describe("households: create, display name, leave, remove", () => {
  let w;
  before(async () => { w = await world(); });

  test("create_household makes the caller the owner; a second one is refused", async () => {
    const { rows } = await w.q(A, "select role, display_name from household_members where user_id = $1", [A]);
    assert.deepEqual(rows[0], { role: "owner", display_name: "Ana" });
    await denied(w.rpc(A, "create_household", { p_name: "Again", p_timezone: "UTC", p_display_name: "Ana" }), "already_in_household");
    assert.equal((await w.q(E, "select id from households")).rows.length, 0);
  });

  test("create_household validates name, display name and timezone", async () => {
    await denied(w.rpc(E, "create_household", { p_name: "  ", p_timezone: "UTC", p_display_name: "E" }), "bad_input");
    await denied(w.rpc(E, "create_household", { p_name: "x", p_timezone: "Mars/Olympus", p_display_name: "E" }), "bad_input");
    await denied(w.rpc(E, "create_household", { p_name: "x", p_timezone: "UTC", p_display_name: "bad\u0007name" }), "bad_input");
    await denied(w.rpc(E, "create_household", { p_name: "x".repeat(61), p_timezone: "UTC", p_display_name: "E" }), "bad_input");
    const ok = await w.rpc(E, "create_household", { p_name: "Solo", p_timezone: "Pacific/Auckland", p_display_name: "Eve" });
    assert.ok(ok.create_household);
    // clean up so later tests keep E free
    await w.rpc(E, "leave_household", { p_household_id: ok.create_household });
  });

  test("set_display_name changes only the caller's own name", async () => {
    await w.rpc(B, "set_display_name", { p_household_id: w.h1, p_name: "Benny" });
    const { rows } = await w.q(A, "select display_name from household_members where user_id = $1", [B]);
    assert.equal(rows[0].display_name, "Benny");
    await denied(w.rpc(B, "set_display_name", { p_household_id: w.h1, p_name: "" }), "bad_input");
  });

  test("leaving returns the leaver's unfinished jobs to the board and the owner role passes on", async () => {
    const w2 = await world();
    const mine = await w2.choreInStatus("in_progress", { assignee: A });
    const theirs = await w2.choreInStatus("assigned", { assignee: B });
    const done = await w2.choreInStatus("done", { assignee: A });
    const res = (await w2.rpc(A, "leave_household", { p_household_id: w2.h1 })).leave_household;
    assert.equal(res.household_deleted, false);
    assert.equal(res.new_owner, B); // joined first
    const { rows } = await w2.db.query("select id, status, assignee_id from chores order by title, id");
    const by = Object.fromEntries(rows.map((r) => [r.id, r]));
    assert.deepEqual([by[mine].status, by[mine].assignee_id], ["open", null]);
    assert.deepEqual([by[theirs].status, by[theirs].assignee_id], ["assigned", B]);
    assert.equal(by[done].status, "done");
    const roles = (await w2.db.query("select user_id, role from household_members")).rows;
    assert.equal(roles.find((r) => r.user_id === B).role, "owner");
    assert.equal(roles.find((r) => r.user_id === A), undefined);
    assert.equal((await w2.q(A, "select id from chores")).rows.length, 0, "the leaver sees nothing any more");
    assert.equal((await w2.q(A, "select id from households")).rows.length, 0);
  });

  test("the last member cannot leave a household that has chores; an empty one is deleted", async () => {
    const w2 = await world();
    await w2.chore(C, { p_household_id: w2.h2 });
    await denied(w2.rpc(C, "leave_household", { p_household_id: w2.h2 }), "not_allowed", "42501");
    const w3 = await world();
    const res = (await w3.rpc(C, "leave_household", { p_household_id: w3.h2 })).leave_household;
    assert.equal(res.household_deleted, true);
    assert.equal((await w3.db.query("select id from households where id = $1", [w3.h2])).rows.length, 0);
  });

  test("owner removes a member; a plain member cannot; nobody removes themselves this way", async () => {
    const w2 = await world();
    await denied(w2.rpc(B, "remove_member", { p_household_id: w2.h1, p_user_id: D }), "not_allowed", "42501");
    await denied(w2.rpc(A, "remove_member", { p_household_id: w2.h1, p_user_id: A }), "bad_input");
    await denied(w2.rpc(A, "remove_member", { p_household_id: w2.h1, p_user_id: E }), "not_found");
    const c = await w2.choreInStatus("assigned", { assignee: D });
    await w2.rpc(A, "remove_member", { p_household_id: w2.h1, p_user_id: D });
    assert.equal((await w2.q(D, "select id from chores")).rows.length, 0);
    const row = (await w2.db.query("select status, assignee_id from chores where id = $1", [c])).rows[0];
    assert.deepEqual(row, { status: "open", assignee_id: null });
    const ev = (await w2.db.query("select event, actor_id from chore_events where chore_id = $1", [c])).rows;
    assert.deepEqual(ev, [{ event: "unassigned", actor_id: A }], "one 'unassigned' event, actor = the owner who removed them");
  });
});

describe("invites", () => {
  let w;
  before(async () => { w = await world(); });
  const redeem = async (user, code, name = "Newcomer") => (await w.rpc(user, "redeem_invite", { p_code: code, p_display_name: name })).redeem_invite;
  const invite = () => w.rpc(C, "create_invite", { p_household_id: w.h2 });

  test("the code has the documented shape and only its SHA-256 hash is stored", async () => {
    const inv = await invite();
    assert.match(inv.code, /^[0-9A-HJKMNP-TV-Z]{5}-[0-9A-HJKMNP-TV-Z]{5}$/);
    assert.ok(new Date(inv.expires_at) > new Date());
    const days = (new Date(inv.expires_at) - Date.now()) / 86400000;
    assert.ok(days > 6.9 && days <= 7.01, "expires in 7 days");
    const { rows } = await w.db.query("select encode(code_hash, 'hex') as h, length(code_hash) as n from household_invites where household_id = $1 and revoked_at is null", [w.h2]);
    assert.equal(rows[0].n, 32);
    const { rows: chk } = await w.db.query("select encode(sha256(convert_to($1, 'UTF8')), 'hex') as h", [inv.code.replace("-", "")]);
    assert.equal(rows[0].h, chk[0].h);
    const dump = JSON.stringify((await w.db.query("select * from household_invites")).rows);
    assert.ok(!dump.includes(inv.code) && !dump.includes(inv.code.replace("-", "")), "plaintext is nowhere in the table");
  });

  test("redeeming works, is single use, and a second person gets the same answer as a wrong code", async () => {
    const inv = await invite();
    const ok = await redeem(E, inv.code, "Eve");
    assert.equal(ok.ok, true);
    assert.equal(ok.household_id, w.h2);
    assert.equal(ok.household_name, "The Lees");
    const member = (await w.db.query("select role, display_name from household_members where user_id = $1", [E])).rows[0];
    assert.deepEqual(member, { role: "member", display_name: "Eve" });
    // E is now in H2 and reads its data
    assert.equal((await w.q(E, "select id from households")).rows[0].id, w.h2);
    // reuse by someone else
    const reused = await redeem(B2(), inv.code);
    const wrong = await redeem(B2b(), "ZZZZZ-ZZZZZ");
    assert.deepEqual(reused, { ok: false, error: "invalid_code" });
    assert.deepEqual(wrong, reused);
  });
  // two extra signed-in users without a household, created on demand
  let extra = 0;
  const spare = [];
  function B2() { return spare[0]; }
  function B2b() { return spare[1]; }
  before(async () => {
    for (let i = 0; i < 6; i++) {
      const id = `ffffffff-0000-4000-8000-0000000000${(10 + i).toString()}`;
      await w.db.query("insert into auth.users (id, email) values ($1, $2)", [id, `${id}@example.test`]);
      spare.push(id);
      extra++;
    }
  });

  test("T-JB-8a: a code that has only expired (never revoked) is refused, and the same code works before it expires", async () => {
    const w2 = await world();
    const inv = await w2.rpc(C, "create_invite", { p_household_id: w2.h2 });
    // still valid: 6 days old, one day left
    await w2.db.query("update household_invites set created_at = now() - interval '6 days', expires_at = now() + interval '1 day' where household_id = $1", [w2.h2]);
    assert.equal((await w2.db.query("select count(*)::int as n from household_invites where household_id = $1 and revoked_at is null and used_at is null", [w2.h2])).rows[0].n, 1);
    await w2.db.query("update household_invites set expires_at = now() - interval '1 minute' where household_id = $1", [w2.h2]);
    const r = (await w2.rpc(E, "redeem_invite", { p_code: inv.code, p_display_name: "Eve" })).redeem_invite;
    assert.deepEqual(r, { ok: false, error: "invalid_code" });
    assert.equal((await w2.db.query("select revoked_at from household_invites where household_id = $1", [w2.h2])).rows[0].revoked_at, null, "not revoked: expiry alone refused it");
    assert.equal((await w2.db.query("select count(*)::int as n from household_members where user_id = $1", [E])).rows[0].n, 0);
  });

  test("expired, revoked, reused and wrong codes are indistinguishable", async () => {
    const expired = await invite();
    await w.db.query("update household_invites set created_at = now() - interval '9 days', expires_at = now() - interval '2 days' where id = (select id from household_invites where revoked_at is null and used_at is null order by created_at desc limit 1)");
    const answers = [JSON.stringify(await redeem(spare[2], expired.code))]; // before anything is revoked, so only expiry refuses it
    const revoked = await invite();
    await w.rpc(C, "revoke_invite", { p_household_id: w.h2 });
    for (const code of [revoked.code, "ABCDE-FGHJK", "short"]) {
      answers.push(JSON.stringify(await redeem(spare[3], code)));
    }
    assert.equal(new Set(answers).size, 1, answers.join(" | "));
    assert.equal(JSON.parse(answers[0]).error, "invalid_code");
  });

  test("T-JB-4: a successful redeem does not clear the caller's earlier failures", async () => {
    const w2 = await world();
    const inv = await w2.rpc(C, "create_invite", { p_household_id: w2.h2 });
    for (let i = 0; i < 4; i++) await w2.rpc(E, "redeem_invite", { p_code: "WRONG-CODE" + i, p_display_name: "Eve" });
    const ok = (await w2.rpc(E, "redeem_invite", { p_code: inv.code, p_display_name: "Eve" })).redeem_invite;
    assert.equal(ok.ok, true);
    assert.equal((await w2.db.query("select count(*)::int as n from private.invite_attempts where user_id = $1", [E])).rows[0].n, 4);
  });

  test("T-JB-1: after a member LEAVES, the invite they could have seen no longer works; the others can make a new one", async () => {
    const w2 = await world();
    const seen = await w2.rpc(B, "create_invite", { p_household_id: w2.h1 }); // B saw (made) the live code
    await w2.rpc(B, "leave_household", { p_household_id: w2.h1 });
    assert.deepEqual((await w2.rpc(B, "redeem_invite", { p_code: seen.code, p_display_name: "Ben" })).redeem_invite, { ok: false, error: "invalid_code" });
    assert.equal((await w2.db.query("select count(*)::int as n from household_members where user_id = $1", [B])).rows[0].n, 0);
    assert.equal((await w2.db.query("select count(*)::int as n from household_invites where household_id = $1 and used_at is null and revoked_at is null", [w2.h1])).rows[0].n, 0);
    const fresh = await w2.rpc(A, "create_invite", { p_household_id: w2.h1 });
    assert.equal((await w2.rpc(B, "redeem_invite", { p_code: fresh.code, p_display_name: "Ben" })).redeem_invite.ok, true, "a new invite still works");
  });

  test("T-JB-1: after a member is REMOVED, the old invite no longer works; invites of another household are untouched", async () => {
    const w2 = await world();
    const seen = await w2.rpc(B, "create_invite", { p_household_id: w2.h1 });
    const other = await w2.rpc(C, "create_invite", { p_household_id: w2.h2 });
    await w2.rpc(A, "remove_member", { p_household_id: w2.h1, p_user_id: B });
    assert.deepEqual((await w2.rpc(B, "redeem_invite", { p_code: seen.code, p_display_name: "Ben" })).redeem_invite, { ok: false, error: "invalid_code" });
    assert.equal((await w2.q(B, "select id from chores")).rows.length, 0);
    assert.equal((await w2.db.query("select count(*)::int as n from household_invites where household_id = $1 and used_at is null and revoked_at is null", [w2.h2])).rows[0].n, 1);
    assert.equal((await w2.rpc(E, "redeem_invite", { p_code: other.code, p_display_name: "Eve" })).redeem_invite.ok, true);
  });

  test("a code typed in lower case, with spaces, O for 0 and I or L for 1, still works", async () => {
    const w2 = await world();
    // find a code whose normalised form has at least one 0 or 1 by generating until it does (bounded)
    let inv, typed;
    for (let i = 0; i < 40; i++) {
      inv = await w2.rpc(C, "create_invite", { p_household_id: w2.h2 });
      typed = inv.code.toLowerCase().replace("-", " ").replace(/0/g, "o").replace(/1/g, "l");
      if (typed !== inv.code.toLowerCase().replace("-", " ")) break;
      await w2.rpc(C, "revoke_invite", { p_household_id: w2.h2 });
    }
    const r = (await w2.rpc(E, "redeem_invite", { p_code: typed, p_display_name: "Eve" })).redeem_invite;
    assert.equal(r.ok, true);
  });

  test("brute force: five wrong codes lock the caller out, even for the right code, then it clears", async () => {
    const w2 = await world();
    const inv = await w2.rpc(C, "create_invite", { p_household_id: w2.h2 });
    const res = [];
    for (let i = 0; i < 5; i++) res.push((await w2.rpc(E, "redeem_invite", { p_code: "WRONG-CODE" + i, p_display_name: "Eve" })).redeem_invite);
    assert.ok(res.every((r) => r.error === "invalid_code"));
    const locked = (await w2.rpc(E, "redeem_invite", { p_code: inv.code, p_display_name: "Eve" })).redeem_invite;
    assert.equal(locked.ok, false);
    assert.equal(locked.error, "too_many_attempts");
    assert.ok(locked.retry_after_seconds >= 1 && locked.retry_after_seconds <= 900);
    assert.equal((await w2.db.query("select count(*)::int as n from private.invite_attempts where user_id = $1", [E])).rows[0].n, 5, "a locked-out call is not recorded");
    assert.equal((await w2.db.query("select count(*)::int as n from household_members where user_id = $1", [E])).rows[0].n, 0);
    // another user is not affected by E's failures
    assert.equal((await w2.db.query("select count(*)::int as n from private.invite_attempts where user_id = $1", [A])).rows[0].n, 0);
    // after 15 minutes the window has passed
    await w2.db.query("update private.invite_attempts set attempted_at = now() - interval '16 minutes' where user_id = $1", [E]);
    const ok = (await w2.rpc(E, "redeem_invite", { p_code: inv.code, p_display_name: "Eve" })).redeem_invite;
    assert.equal(ok.ok, true);
  });

  test("failed attempts are really stored (the function returns, it does not raise)", async () => {
    const w2 = await world();
    await w2.rpc(E, "redeem_invite", { p_code: "AAAAA-AAAAA", p_display_name: "Eve" });
    assert.equal((await w2.db.query("select count(*)::int as n from private.invite_attempts")).rows[0].n, 1);
  });

  test("a bad display name is refused without using up the code or recording an attempt", async () => {
    const w2 = await world();
    const inv = await w2.rpc(C, "create_invite", { p_household_id: w2.h2 });
    const r = (await w2.rpc(E, "redeem_invite", { p_code: inv.code, p_display_name: "  " })).redeem_invite;
    assert.deepEqual(r, { ok: false, error: "bad_input" });
    assert.equal((await w2.db.query("select count(*)::int as n from private.invite_attempts")).rows[0].n, 0);
    assert.equal((await w2.rpc(E, "redeem_invite", { p_code: inv.code, p_display_name: "Eve" })).redeem_invite.ok, true);
  });

  test("a new invite replaces the live one; at most 10 a day; none when the household is full", async () => {
    const w2 = await world();
    const first = await w2.rpc(C, "create_invite", { p_household_id: w2.h2 });
    const second = await w2.rpc(C, "create_invite", { p_household_id: w2.h2 });
    assert.equal((await w2.rpc(E, "redeem_invite", { p_code: first.code, p_display_name: "Eve" })).redeem_invite.error, "invalid_code");
    assert.equal((await w2.db.query("select count(*)::int as n from household_invites where household_id = $1 and used_at is null and revoked_at is null", [w2.h2])).rows[0].n, 1);
    for (let i = 0; i < 8; i++) await w2.rpc(C, "create_invite", { p_household_id: w2.h2 });
    await denied(w2.rpc(C, "create_invite", { p_household_id: w2.h2 }), "limit_reached");
    assert.ok(second.code);
    // full household: 8 members
    const w3 = await world();
    for (let i = 0; i < 6; i++) {
      const id = `eeeeeeee-1111-4000-8000-00000000010${i}`;
      await w3.db.query("insert into auth.users (id) values ($1)", [id]);
      await w3.db.query("insert into household_members (household_id, user_id, display_name) values ($1, $2, 'x')", [w3.h1, id]);
    }
    await denied(w3.rpc(A, "create_invite", { p_household_id: w3.h1 }), "household_full");
  });

  test("a household that filled up after the invite was made refuses the joiner and keeps the code", async () => {
    const w3 = await world();
    const inv = await w3.rpc(A, "create_invite", { p_household_id: w3.h1 });
    for (let i = 0; i < 5; i++) {
      const id = `eeeeeeee-2222-4000-8000-00000000010${i}`;
      await w3.db.query("insert into auth.users (id) values ($1)", [id]);
      await w3.db.query("insert into household_members (household_id, user_id, display_name) values ($1, $2, 'x')", [w3.h1, id]);
    }
    const r = (await w3.rpc(E, "redeem_invite", { p_code: inv.code, p_display_name: "Eve" })).redeem_invite;
    assert.deepEqual(r, { ok: false, error: "household_full" });
    assert.equal((await w3.db.query("select count(*)::int as n from household_invites where used_at is null and revoked_at is null")).rows[0].n, 1);
  });

  test("someone in another household with people or chores is refused; an empty one of their own is removed", async () => {
    const w2 = await world();
    const inv = await w2.rpc(A, "create_invite", { p_household_id: w2.h1 });
    // C owns H2 alone, but H2 has a chore: refused, code kept
    await w2.rpc(C, "create_chore", { p_household_id: w2.h2, p_title: "Mine" });
    assert.deepEqual((await w2.rpc(C, "redeem_invite", { p_code: inv.code, p_display_name: "Cy" })).redeem_invite, { ok: false, error: "already_in_household" });
    // a member of the same household
    assert.equal((await w2.rpc(B, "redeem_invite", { p_code: inv.code, p_display_name: "Ben" })).redeem_invite.error, "already_in_household");
    // E starts an empty household, then redeems: the empty one is deleted
    const eh = (await w2.rpc(E, "create_household", { p_name: "Oops", p_timezone: "UTC", p_display_name: "Eve" })).create_household;
    const ok = (await w2.rpc(E, "redeem_invite", { p_code: inv.code, p_display_name: "Eve" })).redeem_invite;
    assert.equal(ok.ok, true);
    assert.equal((await w2.db.query("select id from households where id = $1", [eh])).rows.length, 0);
    assert.equal((await w2.db.query("select household_id from household_members where user_id = $1", [E])).rows[0].household_id, w2.h1);
  });

  test("anyone in the household may revoke; the revoked code stops working", async () => {
    const w2 = await world();
    const inv = await w2.rpc(A, "create_invite", { p_household_id: w2.h1 });
    await w2.rpc(B, "revoke_invite", { p_household_id: w2.h1 });
    assert.equal((await w2.rpc(E, "redeem_invite", { p_code: inv.code, p_display_name: "Eve" })).redeem_invite.error, "invalid_code");
  });
});

// Expected from ADR 0005 section 2.
const ACTIVE = ["open", "assigned", "in_progress", "reopened", "needs_pro"];
const ALL_STATUS = ["open", "assigned", "in_progress", "done", "verified", "reopened", "needs_pro", "cancelled"];

describe("transition matrix: every action from every status (actor is creator and assignee)", () => {
  let w;
  before(async () => { w = await world(); });
  const allowedFrom = {
    claim: ACTIVE, assign: ACTIVE, start: ["assigned", "reopened"], complete: ACTIVE, verify: ["done"], reopen: ["done"],
    needs_pro: ["open", "assigned", "in_progress", "reopened"], cancel: ACTIVE, update: ACTIVE, add_photo: ACTIVE,
  };
  const call = {
    claim: (id) => w.rpc(A, "claim_chore", { p_id: id }),
    assign: (id) => w.rpc(A, "assign_chore", { p_id: id, p_assignee_id: B }),
    start: (id) => w.rpc(A, "start_chore", { p_id: id }),
    complete: async (id, h1) => {
      const p = w.photoPath(h1, id);
      await w.db.query("insert into storage.objects (bucket_id, name, owner_id) values ('chore-photos', $1, $2)", [p, A]);
      return w.rpc(A, "complete_chore", { p_id: id, p_photo_path: p });
    },
    verify: (id) => w.rpc(A, "verify_chore", { p_id: id }),
    reopen: (id) => w.rpc(A, "reopen_chore", { p_id: id, p_reason: "streaks" }),
    needs_pro: (id) => w.rpc(A, "mark_needs_pro", { p_id: id }),
    cancel: (id) => w.rpc(A, "cancel_chore", { p_id: id }),
    update: (id) => w.rpc(A, "update_chore", { p_id: id, p_title: "Edited", p_category: "other", p_severity: "normal" }),
    add_photo: async (id, h1) => {
      const p = w.photoPath(h1, id);
      // a cancelled or finished chore cannot even receive the object (storage policy), so write it as the superuser
      await w.db.query("insert into storage.objects (bucket_id, name, owner_id) values ('chore-photos', $1, $2)", [p, A]);
      return w.rpc(A, "add_chore_photo", { p_id: id, p_kind: "progress", p_photo_path: p });
    },
  };
  for (const [action, from] of Object.entries(allowedFrom)) {
    for (const status of ALL_STATUS) {
      const ok = from.includes(status);
      test(`${action} from ${status}: ${ok ? "allowed" : "bad_state"}`, async () => {
        const id = await w.choreInStatus(status, { assignee: action === "claim" ? null : A });
        const p = call[action](id, w.h1);
        if (ok) await p; else await denied(p, "bad_state", "P0001");
      });
    }
  }
});

describe("who may do what", () => {
  let w;
  before(async () => { w = await world(); });

  test("create_chore: open, or assigned to any member; bad input is refused; replays are idempotent", async () => {
    const open = await w.chore(A);
    assert.deepEqual([open.status, open.assignee_id, open.created_by], ["open", null, A]);
    const assigned = await w.chore(A, { p_assignee_id: B });
    assert.deepEqual([assigned.status, assigned.assignee_id], ["assigned", B]);
    const selfAssigned = await w.chore(B, { p_assignee_id: B });
    assert.equal(selfAssigned.status, "assigned");
    await denied(w.chore(A, { p_category: "not_a_category" }), "bad_input");
    await denied(w.chore(A, { p_severity: "urgent" }), "bad_input");
    await denied(w.chore(A, { p_title: "" }), "bad_input");
    await denied(w.chore(A, { p_title: "a\u0000b".replace("\u0000", "\u0007") }), "bad_input");
    await denied(w.chore(A, { p_repeat_unit: "week", p_repeat_every: 1 }), "bad_input"); // a repeat needs a due date
    await denied(w.chore(A, { p_repeat_unit: "week" }), "bad_input");
    await denied(w.chore(A, { p_repeat_unit: "year", p_repeat_every: 1, p_due_on: "2027-01-01" }), "bad_input");
    const id = randomUUID();
    const first = await w.chore(A, { p_id: id });
    const again = await w.chore(A, { p_id: id });
    assert.equal(first.id, again.id);
    await denied(w.chore(B, { p_id: id }), "bad_input"); // someone else's id
    assert.equal((await w.db.query("select count(*)::int as n from chores where id = $1", [id])).rows[0].n, 1);
  });

  test("claim: any member, once; the second claimer gets bad_state", async () => {
    const c = await w.chore(A);
    const claimed = await w.rpc(B, "claim_chore", { p_id: c.id });
    assert.deepEqual([claimed.status, claimed.assignee_id], ["assigned", B]);
    await denied(w.rpc(D, "claim_chore", { p_id: c.id }), "bad_state");
  });

  test("assign: creator or current assignee only; null returns it to the board", async () => {
    const c = await w.chore(A);
    await denied(w.rpc(B, "assign_chore", { p_id: c.id, p_assignee_id: B }), "not_allowed", "42501");
    await w.rpc(A, "assign_chore", { p_id: c.id, p_assignee_id: B });
    await w.rpc(B, "assign_chore", { p_id: c.id, p_assignee_id: D }); // assignee hands it on
    await denied(w.rpc(B, "assign_chore", { p_id: c.id, p_assignee_id: A }), "not_allowed"); // no longer the assignee
    const back = await w.rpc(A, "assign_chore", { p_id: c.id, p_assignee_id: null });
    assert.deepEqual([back.status, back.assignee_id], ["open", null]);
  });

  test("start: the assignee only", async () => {
    const c = await w.chore(A, { p_assignee_id: B });
    await denied(w.rpc(A, "start_chore", { p_id: c.id }), "not_allowed");
    await denied(w.rpc(D, "start_chore", { p_id: c.id }), "not_allowed");
    assert.equal((await w.rpc(B, "start_chore", { p_id: c.id })).status, "in_progress");
  });

  test("complete: needs a real photo of this chore uploaded by the caller; assignee only", async () => {
    const c = await w.chore(A, { p_assignee_id: B });
    const mine = w.photoPath(w.h1, c.id);
    await denied(w.rpc(B, "complete_chore", { p_id: c.id, p_photo_path: mine }), "photo_missing", "P0001"); // not uploaded yet
    await denied(w.rpc(B, "complete_chore", { p_id: c.id, p_photo_path: null }), "photo_missing");
    await denied(w.rpc(B, "complete_chore", { p_id: c.id, p_photo_path: "../../etc/passwd" }), "photo_missing");
    await w.putObject(B, mine);
    const other = await w.chore(A);
    await denied(w.rpc(B, "complete_chore", { p_id: c.id, p_photo_path: w.photoPath(w.h1, other.id) }), "photo_missing"); // another chore's folder
    const theirs = w.photoPath(w.h1, c.id);
    await w.putObject(D, theirs);
    await denied(w.rpc(B, "complete_chore", { p_id: c.id, p_photo_path: theirs }), "photo_missing"); // uploaded by someone else
    await denied(w.rpc(D, "complete_chore", { p_id: c.id, p_photo_path: theirs }), "not_allowed"); // D is not the assignee
    await denied(w.rpc(A, "complete_chore", { p_id: c.id, p_photo_path: mine }), "not_allowed"); // creator is not the assignee either
    const done = await w.rpc(B, "complete_chore", { p_id: c.id, p_photo_path: mine, p_note: "Sorted" });
    assert.deepEqual([done.status, done.completed_by, done.completion_note, done.verified_at], ["done", B, "Sorted", null]);
    const photos = (await w.db.query("select kind, uploaded_by, storage_path from chore_photos where chore_id = $1", [c.id])).rows;
    assert.deepEqual(photos, [{ kind: "after", uploaded_by: B, storage_path: mine }]);
    await denied(w.rpc(B, "complete_chore", { p_id: c.id, p_photo_path: mine }), "bad_state"); // already done
  });

  test("complete: a member may finish an unassigned job and becomes its assignee; it waits for a checker even if the creator did it", async () => {
    const c = await w.chore(A);
    const p = w.photoPath(w.h1, c.id);
    await w.putObject(B, p);
    const done = await w.rpc(B, "complete_chore", { p_id: c.id, p_photo_path: p });
    assert.deepEqual([done.status, done.assignee_id, done.completed_by], ["done", B, B]);
    const mine = await w.chore(A, { p_assignee_id: A });
    const p2 = w.photoPath(w.h1, mine.id);
    await w.putObject(A, p2);
    const own = await w.rpc(A, "complete_chore", { p_id: mine.id, p_photo_path: p2 });
    assert.deepEqual([own.status, own.verified_at], ["done", null], "three members, so the partner checks it");
  });

  test("a household of one verifies its own completion at once, and both events are logged", async () => {
    const solo = await w.rpc(C, "create_chore", { p_household_id: w.h2, p_title: "Solo", p_assignee_id: C });
    const p = w.photoPath(w.h2, solo.id);
    await w.putObject(C, p);
    const v = await w.rpc(C, "complete_chore", { p_id: solo.id, p_photo_path: p });
    assert.deepEqual([v.status, v.verified_by], ["verified", C]);
    const ev = (await w.q(C, "select event from chore_events where chore_id = $1 order by id", [solo.id])).rows.map((r) => r.event);
    assert.deepEqual(ev, ["created", "done", "verified"]);
  });

  test("verify and reopen: any member except the completer, from done only; reopen needs a reason and keeps the assignee", async () => {
    const c = await w.chore(A, { p_assignee_id: B });
    const p = w.photoPath(w.h1, c.id);
    await w.putObject(B, p);
    await w.rpc(B, "complete_chore", { p_id: c.id, p_photo_path: p });
    await denied(w.rpc(B, "verify_chore", { p_id: c.id }), "not_allowed", "42501"); // the completer cannot check their own work
    await denied(w.rpc(B, "reopen_chore", { p_id: c.id, p_reason: "x" }), "not_allowed");
    await denied(w.rpc(C, "verify_chore", { p_id: c.id }), "not_found"); // other household
    await denied(w.rpc(A, "reopen_chore", { p_id: c.id, p_reason: "  " }), "bad_input");
    await denied(w.rpc(A, "reopen_chore", { p_id: c.id, p_reason: "x".repeat(301) }), "bad_input");
    const board = (await w.q(D, "select can_check from chore_board where id = $1", [c.id])).rows[0];
    assert.equal(board.can_check, true, "a third member, not the creator, may check");
    assert.equal((await w.q(B, "select can_check from chore_board where id = $1", [c.id])).rows[0].can_check, false);
    const re = await w.rpc(D, "reopen_chore", { p_id: c.id, p_reason: "Still dripping" });
    assert.deepEqual([re.status, re.assignee_id, re.reopen_reason, re.completed_by, re.completed_at], ["reopened", B, "Still dripping", null, null]);
    assert.ok(re.reopened_at);
    assert.equal((await w.q(A, "select can_check from chore_board where id = $1", [c.id])).rows[0].can_check, false, "only done jobs can be checked");
    assert.equal((await w.db.query("select count(*)::int as n from chore_photos where chore_id = $1", [c.id])).rows[0].n, 1, "the photo stays");
    // the same assignee starts again and must give a NEW after photo
    await w.rpc(B, "start_chore", { p_id: c.id });
    await denied(w.rpc(B, "complete_chore", { p_id: c.id, p_photo_path: p }), "bad_input"); // path reuse
    const p2 = w.photoPath(w.h1, c.id);
    await w.putObject(B, p2);
    await w.rpc(B, "complete_chore", { p_id: c.id, p_photo_path: p2 });
    const ver = await w.rpc(D, "verify_chore", { p_id: c.id });
    assert.deepEqual([ver.status, ver.verified_by], ["verified", D]);
    await denied(w.rpc(D, "verify_chore", { p_id: c.id }), "bad_state");
    await denied(w.rpc(A, "reopen_chore", { p_id: c.id, p_reason: "too late" }), "bad_state"); // verified is final
    await denied(w.rpc(A, "reopen_chore", { p_id: c.id, p_reason: "too late" }), "bad_state", "P0001");
  });

  test("the event log has one row per transition, nothing for edits or photos, and clients cannot write it", async () => {
    const c = await w.chore(A);
    await w.rpc(B, "claim_chore", { p_id: c.id });
    await w.rpc(B, "assign_chore", { p_id: c.id, p_assignee_id: D });
    await w.rpc(D, "assign_chore", { p_id: c.id, p_assignee_id: null });
    await w.rpc(A, "update_chore", { p_id: c.id, p_title: "Edited", p_category: "other", p_severity: "normal" });
    const pp = w.photoPath(w.h1, c.id);
    await w.putObject(A, pp);
    await w.rpc(A, "add_chore_photo", { p_id: c.id, p_kind: "before", p_photo_path: pp });
    await w.rpc(B, "claim_chore", { p_id: c.id });
    await w.rpc(B, "start_chore", { p_id: c.id });
    const p = w.photoPath(w.h1, c.id);
    await w.putObject(B, p);
    await w.rpc(B, "complete_chore", { p_id: c.id, p_photo_path: p });
    await w.rpc(A, "reopen_chore", { p_id: c.id, p_reason: "again" });
    await w.rpc(B, "mark_needs_pro", { p_id: c.id });
    await w.rpc(A, "cancel_chore", { p_id: c.id });
    const rows = (await w.q(D, "select event, actor_id, assignee_id from chore_events where chore_id = $1 order by id", [c.id])).rows;
    assert.deepEqual(rows.map((r) => r.event), ["created", "claimed", "assigned", "unassigned", "claimed", "started", "done", "reopened", "needs_pro", "cancelled"]);
    assert.deepEqual([rows[0].actor_id, rows[1].assignee_id, rows[2].assignee_id, rows[3].assignee_id, rows[6].actor_id], [A, B, D, null, B]);
    assert.equal((await w.q(C, "select id from chore_events where chore_id = $1", [c.id])).rows.length, 0, "other households see no events");
    assert.ok((await w.q(C, "select id from chore_events")).rows.every((r) => r.id), "C still sees its own household's events");
    await rlsDenied(w.q(A, "insert into chore_events (chore_id, household_id, event) values ($1, $2, 'done')", [c.id, w.h1]));
    await rlsDenied(w.q(A, "delete from chore_events"));
    await rlsDenied(w.q(A, "update chore_events set event = 'created'"));
    await rlsDenied(w.q(null, "select * from chore_events"));
    const priv = await w.db.query("select has_function_privilege('authenticated', 'private.log_event(uuid, uuid, text, uuid)', 'execute') as e");
    assert.equal(priv.rows[0].e, false);
  });

  test("leaving writes an 'unassigned' event for each job handed back", async () => {
    const w2 = await world();
    const a = await w2.choreInStatus("assigned", { assignee: B });
    const b = await w2.choreInStatus("in_progress", { assignee: B });
    await w2.rpc(B, "leave_household", { p_household_id: w2.h1 });
    const ev = (await w2.db.query("select chore_id, event, actor_id from chore_events order by chore_id")).rows;
    assert.deepEqual(ev.map((e) => e.event), ["unassigned", "unassigned"]);
    assert.deepEqual(ev.map((e) => e.chore_id).sort(), [a, b].sort());
    assert.ok(ev.every((e) => e.actor_id === B));
  });

  test("when the creator has left, any member acts as creator (cancel, update, assign)", async () => {
    const w2 = await world();
    const id = await w2.choreInStatus("open", { assignee: null, createdBy: A });
    await denied(w2.rpc(D, "cancel_chore", { p_id: id }), "not_allowed"); // A is still here
    await w2.rpc(A, "leave_household", { p_household_id: w2.h1 });
    assert.equal((await w2.rpc(D, "cancel_chore", { p_id: id })).status, "cancelled");
  });

  test("needs_pro: any member; the creator can send it back to the board", async () => {
    const c = await w.chore(A);
    assert.equal((await w.rpc(D, "mark_needs_pro", { p_id: c.id })).status, "needs_pro");
    const back = await w.rpc(A, "assign_chore", { p_id: c.id, p_assignee_id: null });
    assert.equal(back.status, "open");
  });

  test("cancel: the creator only; a cancelled job rejects every further action", async () => {
    const c = await w.chore(A, { p_assignee_id: B });
    await denied(w.rpc(B, "cancel_chore", { p_id: c.id }), "not_allowed");
    const x = await w.rpc(A, "cancel_chore", { p_id: c.id });
    assert.deepEqual([x.status, !!x.cancelled_at], ["cancelled", true]);
    for (const [u, fn, args] of [[B, "claim_chore", {}], [B, "start_chore", {}], [A, "assign_chore", { p_assignee_id: B }], [A, "cancel_chore", {}], [B, "mark_needs_pro", {}]]) {
      await assert.rejects(w.rpc(u, fn, { p_id: c.id, ...args }), (e) => e.message === "bad_state" || e.message === "not_allowed");
    }
  });

  test("update_chore: creator or assignee; a third member is refused; invalid values are bad_input", async () => {
    const c = await w.chore(A, { p_assignee_id: B });
    const args = { p_id: c.id, p_title: "New title", p_category: "plumbing", p_severity: "high", p_room: "Kitchen", p_due_on: "2027-03-01" };
    await denied(w.rpc(D, "update_chore", args), "not_allowed");
    const u1 = await w.rpc(B, "update_chore", args);
    assert.deepEqual([u1.title, u1.category, u1.severity, u1.room, u1.status, u1.assignee_id], ["New title", "plumbing", "high", "Kitchen", "assigned", B]);
    await w.rpc(A, "update_chore", args);
    await denied(w.rpc(A, "update_chore", { ...args, p_category: "bogus" }), "bad_input");
    await denied(w.rpc(A, "update_chore", { ...args, p_title: "" }), "bad_input");
  });
});

describe("repeating jobs", () => {
  let w;
  before(async () => { w = await world(); });
  const today = async () => (await w.db.query("select (now() at time zone 'UTC')::date::text as d")).rows[0].d;
  const shift = async (days) => (await w.db.query("select ((now() at time zone 'UTC')::date + $1::int)::text as d", [days])).rows[0].d;
  const complete = async (user, c) => {
    const p = w.photoPath(w.h1, c.id);
    await w.putObject(user, p);
    return w.rpc(user, "complete_chore", { p_id: c.id, p_photo_path: p });
  };

  test("completing creates the next occurrence once, due after today, keeping the rule and assignee", async () => {
    const due = await shift(-20);
    const c = await w.chore(A, { p_title: "Bins", p_due_on: due, p_repeat_unit: "week", p_repeat_every: 1, p_assignee_id: B, p_category: "cleaning", p_room: "Garage" });
    await complete(B, c);
    const next = (await w.db.query("select * from chores where repeat_of = $1", [c.id])).rows;
    assert.equal(next.length, 1);
    assert.equal(next[0].status, "assigned");
    assert.equal(next[0].assignee_id, B);
    assert.deepEqual([next[0].title, next[0].category, next[0].room, next[0].repeat_unit, next[0].repeat_every, next[0].created_by],
      ["Bins", "cleaning", "Garage", "week", 1, A]);
    // -20 days weekly: -13, -6, +1 -> tomorrow
    assert.equal((await w.db.query("select due_on::text as d from chores where id = $1", [next[0].id])).rows[0].d, await shift(1));
    // reopen and complete again: no second occurrence
    await w.rpc(A, "reopen_chore", { p_id: c.id, p_reason: "again" });
    await w.rpc(B, "start_chore", { p_id: c.id });
    await complete(B, c);
    assert.equal((await w.db.query("select count(*)::int as n from chores where repeat_of = $1", [c.id])).rows[0].n, 1);
  });

  test("a series from a future due date steps by its own interval; an unassigned one stays open", async () => {
    const c = await w.chore(A, { p_title: "Filter", p_due_on: await shift(3), p_repeat_unit: "month", p_repeat_every: 3 });
    await complete(D, c);
    const next = (await w.db.query("select status, assignee_id, due_on::text as d from chores where repeat_of = $1", [c.id])).rows[0];
    assert.equal(next.status, "assigned"); // D completed it, so D became the assignee and the rule carries it on
    assert.equal(next.assignee_id, D);
    const expected = (await w.db.query("select (($1::date) + interval '3 months')::date::text as d", [await shift(3)])).rows[0].d;
    assert.equal(next.d, expected);
  });

  test("a creator's own repeating job (waits for a checker) also repeats; a one-off does not; cancelling the next ends the series", async () => {
    const c = await w.chore(A, { p_due_on: await today(), p_repeat_unit: "day", p_repeat_every: 2, p_assignee_id: A });
    const done = await complete(A, c);
    assert.equal(done.status, "done");
    const next = (await w.db.query("select id, due_on::text as d from chores where repeat_of = $1", [c.id])).rows[0];
    assert.equal(next.d, await shift(2));
    const one = await w.chore(A, { p_assignee_id: A });
    await complete(A, one);
    assert.equal((await w.db.query("select count(*)::int as n from chores where repeat_of = $1", [one.id])).rows[0].n, 0);
    await w.rpc(A, "cancel_chore", { p_id: next.id });
    assert.equal((await w.db.query("select count(*)::int as n from chores where repeat_of = $1", [next.id])).rows[0].n, 0);
  });
});

describe("urgency band and board", () => {
  let w;
  before(async () => { w = await world(); });
  const score = async (cat, sev, dueOffset, ageDays) => {
    const { rows } = await w.db.query(
      `select private.urgency_score($1, $2, case when $3::int is null then null else date '2027-01-31' + $3::int end,
         timestamptz '2027-01-31 12:00+00' - make_interval(days => $4::int), date '2027-01-31') as s`, [cat, sev, dueOffset, ageDays]);
    return rows[0].s;
  };
  const band = async (status, cat, sev, dueOffset, ageDays) => {
    const { rows } = await w.db.query(
      `select private.urgency_band($1, $2, $3, case when $4::int is null then null else date '2027-01-31' + $4::int end,
         timestamptz '2027-01-31 12:00+00' - make_interval(days => $5::int), date '2027-01-31') as b`, [status, cat, sev, dueOffset, ageDays]);
    return rows[0].b;
  };

  test("score follows 01 section 3.1: safety 40, spreads or high severity 20, overdue 0 to 20 over 14 days, age 0 to 10 over 60", async () => {
    assert.equal(await score("other", "normal", null, 0), 0);
    assert.equal(await score("gas", "normal", null, 0), 40);
    assert.equal(await score("leak", "normal", null, 0), 20);
    assert.equal(await score("other", "high", null, 0), 20);
    assert.equal(await score("water_leak_active", "normal", null, 0), 60); // safety and spreads
    assert.equal(await score("other", "normal", -7, 0), 10);
    assert.equal(await score("other", "normal", -14, 0), 20);
    assert.equal(await score("other", "normal", -100, 0), 20); // capped
    assert.equal(await score("other", "normal", 5, 0), 0); // not due yet
    assert.equal(await score("other", "normal", 0, 0), 0); // due today is not overdue
    assert.equal(await score("other", "normal", null, 30), 5);
    assert.equal(await score("other", "normal", null, 60), 10);
    assert.equal(await score("other", "normal", null, 600), 10); // capped
    assert.equal(await score("water_leak_active", "high", -30, 90), 90); // 40 + 20 + 20 + 10
    assert.ok((await score("water_leak_active", "high", -30, 90)) <= 100);
  });

  test("bands: 80 and over urgent, 50 to 79 soon, otherwise none; two safety floors; finished jobs have no band", async () => {
    assert.equal(await band("open", "other", "normal", null, 0), null);
    assert.equal(await band("open", "leak", "normal", null, 0), null); // 20
    assert.equal(await band("open", "leak", "high", -14, 0), null); // spreads and high severity count once: 20 + 20 = 40
    assert.equal(await band("open", "leak", "high", -14, 60), "soon"); // 20 + 20 + 10 = 50
    assert.equal(await band("open", "water_leak_active", "normal", -14, 0), "urgent"); // 60 + 20 = 80
    assert.equal(await band("open", "water_leak_active", "normal", -13, 0), "soon"); // 60 + 18 = 78
    assert.equal(await band("open", "roof", "high", -14, 60), "soon"); // 20 + 20 + 10 = 50
    assert.equal(await band("open", "gas", "normal", null, 0), "soon"); // floor: a fresh safety job is at least soon
    assert.equal(await band("open", "gas", "high", null, 0), "urgent"); // floor: safety and high severity
    assert.equal(await band("open", "broken_lock", "low", null, 0), "soon");
    for (const s of ["done", "verified", "cancelled"]) assert.equal(await band(s, "gas", "high", -30, 90), null, s);
    for (const s of ACTIVE) assert.notEqual(await band(s, "gas", "high", null, 0), null, s);
  });

  test("chore_board adds band, rank and is_overdue, never the score, and respects the household's timezone", async () => {
    const mk = (over) => w.chore(A, over);
    await mk({ p_title: "gas", p_category: "gas", p_severity: "high" });
    await mk({ p_title: "lock", p_category: "broken_lock" });
    await mk({ p_title: "plain" });
    const { rows } = await w.q(B, "select title, urgency_band, urgency_rank, is_overdue from chore_board order by urgency_rank, title");
    const by = Object.fromEntries(rows.map((r) => [r.title, r]));
    assert.deepEqual([by.gas.urgency_band, by.gas.urgency_rank], ["urgent", 0]);
    assert.deepEqual([by.lock.urgency_band, by.lock.urgency_rank], ["soon", 1]);
    assert.deepEqual([by.plain.urgency_band, by.plain.urgency_rank], [null, 2]);
    const cols = (await w.db.query("select column_name from information_schema.columns where table_name = 'chore_board'")).rows.map((r) => r.column_name);
    assert.ok(!cols.some((c) => /score/.test(c)), "no score column");
    assert.ok(cols.includes("urgency_band") && cols.includes("urgency_rank") && cols.includes("is_overdue"));

    // timezone: Kiritimati is UTC+14, so its local date is a day ahead of UTC for part of every day
    const tz = await w.rpc(E, "create_household", { p_name: "Far east", p_timezone: "Pacific/Kiritimati", p_display_name: "Eve" });
    const local = (await w.db.query("select (now() at time zone 'Pacific/Kiritimati')::date as d")).rows[0].d;
    const iso = (d) => d.toISOString().slice(0, 10);
    const yesterday = new Date(local.getTime() - 86400000);
    await w.rpc(E, "create_chore", { p_household_id: tz.create_household, p_title: "late", p_due_on: iso(yesterday) });
    await w.rpc(E, "create_chore", { p_household_id: tz.create_household, p_title: "today", p_due_on: iso(local) });
    const e = (await w.q(E, "select title, is_overdue from chore_board")).rows;
    assert.equal(e.find((r) => r.title === "late").is_overdue, true);
    assert.equal(e.find((r) => r.title === "today").is_overdue, false);
    assert.equal((await w.q(B, "select title from chore_board where title in ('late', 'today')")).rows.length, 0, "the other household's rows stay hidden");
    await w.rpc(E, "leave_household", { p_household_id: tz.create_household }).catch(() => {});
  });
});

describe("fair share", () => {
  test("counts done and verified jobs in the last 30 days per current member; reopening and old work do not count", async () => {
    const w = await world();
    const finish = async (user, assignee, over = {}) => {
      const c = await w.chore(A, { p_assignee_id: assignee, ...over });
      const p = w.photoPath(w.h1, c.id);
      await w.putObject(user, p);
      return w.rpc(user, "complete_chore", { p_id: c.id, p_photo_path: p });
    };
    const b1 = await finish(B, B);
    await finish(B, B);
    await finish(A, A); // creator's own: verified at once
    const old = await finish(B, B);
    await w.db.query("update chores set completed_at = now() - interval '31 days' where id = $1", [old.id]);
    const reopened = await finish(B, B);
    await w.rpc(A, "reopen_chore", { p_id: reopened.id, p_reason: "again" });
    const count = async (user) => Object.fromEntries((await w.q(user, "select user_id, display_name, completed_30d from household_fair_share")).rows.map((r) => [r.user_id, r]));
    const t = await count(D);
    assert.equal(t[B].completed_30d, 2);
    assert.equal(t[A].completed_30d, 1);
    assert.equal(t[D].completed_30d, 0); // everyone is listed, even with zero
    assert.equal(t[B].display_name, "Ben");
    assert.equal(Object.keys(t).length, 3);
    assert.ok(b1.id);
    // another household sees only its own people; a leaver drops off the list
    assert.deepEqual(Object.keys(await count(C)), [C]);
    await w.rpc(D, "leave_household", { p_household_id: w.h1 });
    assert.equal(Object.keys(await count(A)).length, 2);
    const cols = (await w.db.query("select column_name from information_schema.columns where table_name = 'household_fair_share' order by ordinal_position")).rows.map((r) => r.column_name);
    assert.deepEqual(cols, ["household_id", "user_id", "display_name", "completed_30d"]);
  });
});

describe("photos and the chore-photos bucket", () => {
  let w, c;
  before(async () => { w = await world(); c = (await w.chore(A)).id; });

  test("the bucket is private, 3 MB, webp or jpeg only", async () => {
    const { rows } = await w.db.query("select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'chore-photos'");
    assert.deepEqual(rows[0], { public: false, file_size_limit: 3145728, allowed_mime_types: ["image/webp", "image/jpeg"] });
  });

  test("members can upload (webp and jpg) and read; the other household cannot read, upload or touch them", async () => {
    const webp = w.photoPath(w.h1, c);
    const jpg = w.photoPath(w.h1, c, "jpg");
    await w.putObject(A, webp);
    await w.putObject(B, jpg);
    assert.equal((await w.q(B, "select name from storage.objects")).rows.length, 2);
    assert.equal((await w.q(C, "select name from storage.objects")).rows.length, 0);
    assert.equal((await w.q(E, "select name from storage.objects")).rows.length, 0);
    await rlsDenied(w.putObject(C, w.photoPath(w.h1, c)));
    await rlsDenied(w.putObject(E, w.photoPath(w.h1, c)));
    // hosted Supabase grants anon select on storage.objects; RLS leaves it nothing to see (the shared emulation does the same)
    assert.equal((await w.q(null, "select name from storage.objects")).rows.length, 0);
    // no update and no delete policy: both touch zero rows, even for the owner of the household
    assert.equal((await w.q(A, "update storage.objects set name = name || 'x'")).affectedRows, 0);
    assert.equal((await w.q(A, "delete from storage.objects")).affectedRows, 0);
    assert.equal((await w.q(C, "delete from storage.objects")).affectedRows, 0);
    assert.equal((await w.db.query("select count(*)::int as n from storage.objects")).rows[0].n, 2);
  });

  test("path isolation: wrong shape, wrong household, unknown or other-household chore, wrong type, upper case", async () => {
    const other = (await w.rpc(C, "create_chore", { p_household_id: w.h2, p_title: "theirs" })).id;
    const u = randomUUID();
    const bad = [
      `household/${w.h1}/chore/${c}/${u}.png`,
      `household/${w.h1}/chore/${c}/${u}.webp.exe`,
      `household/${w.h1}/chore/${c}/${u}`,
      `household/${w.h1}/chore/${c}/sub/${u}.webp`,
      `household/${w.h1}/${c}/${u}.webp`,
      `household/${w.h1}/chore/${randomUUID()}/${u}.webp`, // chore does not exist
      `household/${w.h1}/chore/${other}/${u}.webp`, // chore of another household
      `household/${w.h2}/chore/${c}/${u}.webp`, // right chore, wrong household folder
      `household/${w.h2}/chore/${other}/${u}.webp`, // C's own household, but A is not a member
      `household/${w.h1.toUpperCase()}/chore/${c}/${u}.webp`,
      `household/not-a-uuid/chore/${c}/${u}.webp`,
      `${w.h1}/chore/${c}/${u}.webp`,
      `/household/${w.h1}/chore/${c}/${u}.webp`,
      `household/${w.h1}/chore/${c}/../${u}.webp`,
      `household/${w.h1}/chore/${c}/${u}.webp\n`,
    ];
    for (const p of bad) await rlsDenied(w.putObject(A, p));
    await w.putObject(C, `household/${w.h2}/chore/${other}/${u}.webp`); // C's own is fine
  });

  test("no object can go into a finished or cancelled chore's folder", async () => {
    const x = (await w.chore(A)).id;
    await w.rpc(A, "cancel_chore", { p_id: x });
    await rlsDenied(w.putObject(A, w.photoPath(w.h1, x)));
    const v = await w.choreInStatus("verified");
    await rlsDenied(w.putObject(A, w.photoPath(w.h1, v)));
    const d = await w.choreInStatus("done");
    await rlsDenied(w.putObject(A, w.photoPath(w.h1, d)));
  });

  test("add_chore_photo: before and progress only; idempotent; ten at most; the object must exist and be yours", async () => {
    const x = (await w.chore(A)).id;
    const p = w.photoPath(w.h1, x);
    await denied(w.rpc(A, "add_chore_photo", { p_id: x, p_kind: "before", p_photo_path: p }), "photo_missing");
    await w.putObject(A, p);
    await denied(w.rpc(A, "add_chore_photo", { p_id: x, p_kind: "after", p_photo_path: p }), "bad_input"); // after only via complete_chore
    await denied(w.rpc(A, "add_chore_photo", { p_id: x, p_kind: "receipt", p_photo_path: p }), "bad_input");
    await denied(w.rpc(B, "add_chore_photo", { p_id: x, p_kind: "before", p_photo_path: p }), "photo_missing"); // A uploaded it, not B
    const id1 = (await w.rpc(A, "add_chore_photo", { p_id: x, p_kind: "before", p_photo_path: p })).add_chore_photo;
    const id2 = (await w.rpc(A, "add_chore_photo", { p_id: x, p_kind: "before", p_photo_path: p })).add_chore_photo;
    assert.equal(id1, id2);
    const rows = (await w.db.query("select kind, uploaded_by from chore_photos where chore_id = $1", [x])).rows;
    assert.deepEqual(rows, [{ kind: "before", uploaded_by: A }]);
    for (let i = 0; i < 9; i++) {
      const q2 = w.photoPath(w.h1, x);
      await w.putObject(A, q2);
      await w.rpc(A, "add_chore_photo", { p_id: x, p_kind: "progress", p_photo_path: q2 });
    }
    const extra = w.photoPath(w.h1, x);
    await w.putObject(A, extra);
    await denied(w.rpc(A, "add_chore_photo", { p_id: x, p_kind: "progress", p_photo_path: extra }), "limit_reached");
    // a path inside another chore's folder is refused
    const y = (await w.chore(A)).id;
    await denied(w.rpc(A, "add_chore_photo", { p_id: y, p_kind: "before", p_photo_path: extra }), "photo_missing");
  });

  test("the photo rows are visible to the household and not to others, and clients cannot edit or delete them", async () => {
    assert.ok((await w.q(B, "select id from chore_photos")).rows.length >= 1);
    assert.equal((await w.q(C, "select id from chore_photos")).rows.length, 0);
    await rlsDenied(w.q(A, "delete from chore_photos"));
    await rlsDenied(w.q(A, "update chore_photos set kind = 'after'"));
  });
});

describe("repeat ranges and my_household", () => {
  let w;
  before(async () => { w = await world(); });

  test("repeat every: day 1-365, week 1-52, month 1-12", async () => {
    const ok = [["day", 1], ["day", 365], ["week", 52], ["month", 12], ["month", 3]];
    const bad = [["day", 366], ["week", 53], ["month", 13], ["day", 0], ["month", 0], ["year", 1]];
    for (const [u, n] of ok) await w.chore(A, { p_due_on: "2027-06-01", p_repeat_unit: u, p_repeat_every: n });
    for (const [u, n] of bad) await denied(w.chore(A, { p_due_on: "2027-06-01", p_repeat_unit: u, p_repeat_every: n }), "bad_input", "22023");
  });

  test("my_household: one row for the caller with role, name, count and has_chores; none before a household", async () => {
    const before = (await w.q(B, "select * from my_household")).rows;
    assert.equal(before.length, 1);
    assert.deepEqual([before[0].household_id, before[0].name, before[0].timezone, before[0].my_role, before[0].my_display_name, before[0].member_count],
      [w.h1, "Ana & Ben", "UTC", "member", "Ben", 3]);
    assert.equal((await w.q(A, "select my_role from my_household")).rows[0].my_role, "owner");
    assert.equal((await w.q(E, "select * from my_household")).rows.length, 0);
    assert.equal((await w.q(C, "select household_id, member_count, has_chores from my_household")).rows[0].member_count, 1);
    const fresh = await world();
    assert.equal((await fresh.q(A, "select has_chores from my_household")).rows[0].has_chores, false);
    await fresh.chore(A);
    assert.equal((await fresh.q(A, "select has_chores from my_household")).rows[0].has_chores, true);
    await rlsDenied(w.q(null, "select * from my_household"));
    assert.equal((await w.db.query("select has_table_privilege('anon', 'public.my_household', 'select') as a, has_table_privilege('authenticated', 'public.my_household', 'select') as b")).rows[0].a, false);
  });
});

describe("review fixes JB-3, JB-6, JB-8 and the repeat 'created' event", () => {
  test("T-JB-8b: every view in public is security_invoker (so RLS applies to the reader)", async () => {
    const w = await world();
    const { rows } = await w.db.query(`select c.relname, coalesce(c.reloptions @> array['security_invoker=true'], false) as inv
      from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'v'`);
    const names = rows.map((r) => r.relname).sort();
    for (const v of ["chore_board", "household_fair_share", "my_household"]) assert.ok(names.includes(v), v);
    assert.deepEqual(rows.filter((r) => !r.inv), []);
  });

  test("T-JB-3: the 13th object in one chore folder is refused; the 61st upload by one person in 24 h is refused", async () => {
    const w = await world();
    const c1 = (await w.chore(A)).id;
    for (let i = 0; i < 12; i++) await w.putObject(A, w.photoPath(w.h1, c1));
    await rlsDenied(w.putObject(A, w.photoPath(w.h1, c1))); // 13th in the folder
    await rlsDenied(w.putObject(B, w.photoPath(w.h1, c1))); // the folder cap is per chore, whoever uploads
    // five more chores x 12 = 60 for A in total (c1 already holds 12)
    for (let k = 0; k < 4; k++) {
      const c = (await w.chore(A)).id;
      for (let i = 0; i < 12; i++) await w.putObject(A, w.photoPath(w.h1, c));
    }
    assert.equal((await w.db.query("select count(*)::int as n from storage.objects where owner_id = $1", [A])).rows[0].n, 60);
    const c6 = (await w.chore(A)).id;
    await rlsDenied(w.putObject(A, w.photoPath(w.h1, c6))); // the 61st in 24 hours
    await w.putObject(B, w.photoPath(w.h1, c6)); // someone else's allowance is separate
    // after a day the older uploads no longer count
    await w.db.query("update storage.objects set created_at = now() - interval '25 hours' where owner_id = $1", [A]);
    await w.putObject(A, w.photoPath(w.h1, c6));
  });

  test("T-JB-6: with no storage.objects.owner_id the chores migration stops instead of creating a weaker check", async () => {
    const db = (await createDb({ migrations: false })).pg;
    await db.exec(read(MIGRATIONS[0]));
    await db.exec("alter table storage.objects drop column owner_id");
    await assert.rejects(db.exec(read(MIGRATIONS[1])), (e) => /owner_id not found/.test(e.message));
  });

  test("completing a repeating job starts the next occurrence's history with a 'created' event by the completer", async () => {
    const w = await world();
    const c = await w.chore(A, { p_due_on: "2020-01-01", p_repeat_unit: "week", p_repeat_every: 1, p_assignee_id: B });
    const p = w.photoPath(w.h1, c.id);
    await w.putObject(B, p);
    await w.rpc(B, "complete_chore", { p_id: c.id, p_photo_path: p });
    const next = (await w.db.query("select id, assignee_id from chores where repeat_of = $1", [c.id])).rows[0];
    const ev = (await w.db.query("select event, actor_id, assignee_id from chore_events where chore_id = $1", [next.id])).rows;
    assert.deepEqual(ev, [{ event: "created", actor_id: B, assignee_id: B }]);
    assert.equal((await w.db.query("select count(*)::int as n from chore_events where chore_id = $1 and event = 'created'", [c.id])).rows[0].n, 1);
  });

  test("JB-7 (accepted): create_chore with another household's chore id answers bad_input, like any id that is not yours", async () => {
    const w = await world();
    const theirs = (await w.rpc(C, "create_chore", { p_household_id: w.h2, p_title: "theirs" })).id;
    await denied(w.rpc(A, "create_chore", { p_household_id: w.h1, p_title: "x", p_id: theirs }), "bad_input");
    assert.equal((await w.db.query("select count(*)::int as n from chores where id = $1", [theirs])).rows[0].n, 1);
  });
});

describe("re-running the migrations", () => {
  test("running all three again changes nothing and raises no error", async () => {
    const w = await world();
    const c = (await w.chore(A)).id;
    const before = (await w.db.query("select (select count(*) from chores)::int as c, (select count(*) from household_members)::int as m")).rows[0];
    for (const m of MIGRATIONS) await w.db.exec(read(m));
    const after = (await w.db.query("select (select count(*) from chores)::int as c, (select count(*) from household_members)::int as m")).rows[0];
    assert.deepEqual(after, before);
    assert.equal((await w.q(B, "select id from chores where id = $1", [c])).rows.length, 1);
    const pol = (await w.db.query("select count(*)::int as n from pg_policies where schemaname = 'storage'")).rows[0].n;
    assert.equal(pol, 2);
  });
});
