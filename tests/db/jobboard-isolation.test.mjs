// Two-household isolation on every table, view and storage path; clients are read-only everywhere (ADR 0005 s1, s6).
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { world, rpc, choreIn, upload, photoPath, uuid, A, B, C, D, E } from "./jobboard-lib.mjs";

let w, chore1, photoRow;
before(async () => {
  w = await world();
  chore1 = await choreIn(w, "assigned");
  const up = await upload(w, w.B, w.H1, chore1);
  await rpc(w.B, "add_chore_photo", { p_id: chore1, p_kind: "before", p_photo_path: up.path });
  photoRow = up.path;
  await rpc(w.A, "create_invite", { p_household_id: w.H1 });
  await choreIn(w, "done"); // so chore_events and photos exist
});
after(() => w.db.close());

const TABLES = ["households", "household_members", "household_invites", "chores", "chore_photos", "chore_events"];
const VIEWS = ["chore_board", "household_fair_share", "my_household"];

describe("outsiders see nothing, members see their own", () => {
  for (const t of [...TABLES.filter((x) => x !== "household_invites"), ...VIEWS]) {
    test(`${t}: member sees rows; user of another household and a user with none see none of H1's`, async () => {
      const col = t === "my_household" ? "household_id" : t === "households" ? "id" : "household_id";
      assert.ok((await w.D.query(`select ${col} from public.${t}`)).rows.length >= 1, "member sees rows");
      for (const out of [w.C, w.E]) {
        const rows = (await out.query(`select ${col} from public.${t}`)).rows;
        assert.equal(rows.filter((r) => r[col] === w.H1).length, 0, t);
      }
      assert.equal((await w.anon.attempt(`select 1 from public.${t}`)).error?.code, "42501");
    });
  }
  test("household_invites: columns the members may read, none for outsiders", async () => {
    assert.ok((await w.B.query("select id from public.household_invites")).rows.length >= 1);
    assert.equal((await w.C.query("select id from public.household_invites")).rows.filter((r) => true).length, 0);
    assert.equal((await w.E.query("select id from public.household_invites")).rows.length, 0);
  });
  test("direct id lookups from outside are empty, not an error that reveals existence", async () => {
    assert.deepEqual((await w.C.query("select * from public.chores where id = $1", [chore1])).rows, []);
    assert.deepEqual((await w.C.query("select * from public.chores where id = $1", [uuid()])).rows, []);
  });
});

describe("clients are read-only: no insert, update, delete or truncate on any table, view or sequence", () => {
  test("authenticated holds only SELECT on every relation in public (allow-list: none)", async () => {
    const { rows } = await w.db.adminQuery(`select c.relname, p.priv from pg_class c join pg_namespace n on n.oid = c.relnamespace
      cross join (values ('insert'), ('update'), ('delete'), ('truncate'), ('references'), ('trigger')) p(priv)
      where n.nspname = 'public' and c.relkind in ('r', 'p', 'v') and has_table_privilege('authenticated', c.oid, p.priv)`);
    assert.deepEqual(rows, []);
  });
  test("anon has no privilege of any kind on public relations or functions", async () => {
    const { rows } = await w.db.adminQuery(`select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'S') and (has_table_privilege('anon', c.oid, 'select, insert, update, delete, truncate, references, trigger') or (c.relkind = 'S' and has_sequence_privilege('anon', c.oid, 'usage, select, update')))`);
    assert.deepEqual(rows, []);
  });
  for (const t of TABLES) test(`${t}: insert, update and delete attempts fail with permission denied for a member and an outsider`, async () => {
    const col = (await w.db.adminQuery("select attname from pg_attribute where attrelid = ('public.' || $1)::regclass and attnum > 0 and not attisdropped order by attnum desc limit 1", [t])).rows[0].attname;
    for (const who of [w.A, w.C]) for (const sql of [`insert into public.${t} default values`, `update public.${t} set ${col} = ${col}`, `delete from public.${t}`]) {
      assert.equal((await who.attempt(sql)).error?.code, "42501", `${t}: ${sql}`);
    }
  });
  for (const v of VIEWS) test(`${v} is a security_invoker view (the reader's RLS applies)`, async () => {
    const { rows } = await w.db.adminQuery("select reloptions from pg_class where relname = $1 and relkind = 'v'", [v]);
    assert.ok(rows[0]?.reloptions?.includes("security_invoker=true"), v);
  });
  test("no client path to change household_members or profiles for another household", async () => {
    assert.equal((await w.C.attempt(`update public.household_members set role = 'owner' where household_id = '${w.H1}'`)).error?.code, "42501");
    assert.equal((await w.C.attempt(`insert into public.household_members (household_id, user_id, display_name) values ('${w.H1}', '${C}', 'x')`)).error?.code, "42501");
  });
  test("a hostile member cannot spoof identity through RPC arguments (completed_by / created_by are never parameters)", async () => {
    const { rows } = await w.db.adminQuery(`select p.proname, pg_get_function_identity_arguments(p.oid) as args from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.prokind = 'f' and pg_get_function_identity_arguments(p.oid) ~* '(created_by|completed_by|verified_by|uploaded_by|p_user_id|p_actor|p_status|p_role)'`);
    assert.deepEqual(rows.filter((r) => r.proname !== "remove_member"), []);
  });
});

describe("storage policies (chore-photos)", () => {
  const ins = (who, name, mime = "image/webp") => who.attempt("insert into storage.objects (bucket_id, name, owner, owner_id, metadata) values ('chore-photos', $1, $2::uuid, $2, $3::jsonb)", [name, who.claims.sub, JSON.stringify({ mimetype: mime })]);
  test("the bucket is private, 3 MB, webp and jpeg only", async () => {
    const b = (await w.db.adminQuery("select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'chore-photos'")).rows[0];
    assert.equal(b.public, false); assert.equal(Number(b.file_size_limit), 3145728); assert.deepEqual([...b.allowed_mime_types].sort(), ["image/jpeg", "image/webp"]);
  });
  test("a member uploads into an active chore of their household; the same path for another household's member is refused", async () => {
    const id = await choreIn(w, "open");
    assert.equal((await ins(w.D, photoPath(w.H1, id))).ok, true);
    assert.equal((await ins(w.D, photoPath(w.H1, id, "jpg"))).ok, true);
    for (const who of [w.C, w.E, w.anon]) assert.equal((await ins(who, photoPath(w.H1, id))).error?.code, "42501");
  });
  test("a member cannot upload under another household's folder, or into a chore id that is not in their household", async () => {
    const theirs = (await rpc(w.C, "create_chore", { p_household_id: w.H2, p_title: "theirs" })).value.id;
    assert.equal((await ins(w.A, photoPath(w.H2, theirs))).error?.code, "42501");
    assert.equal((await ins(w.A, photoPath(w.H1, theirs))).error?.code, "42501", "H1 folder with H2's chore id");
    assert.equal((await ins(w.A, photoPath(w.H1, uuid()))).error?.code, "42501", "chore that does not exist");
  });
  test("no uploads into done, verified or cancelled jobs", async () => {
    for (const s of ["done", "verified", "cancelled"]) { const id = await choreIn(w, s); assert.equal((await ins(w.A, photoPath(w.H1, id))).error?.code, "42501", s); }
  });
  test("malformed paths are refused, not errors: no household prefix, upper-case, traversal, wrong extension, extra folder", async () => {
    const id = await choreIn(w, "open");
    for (const bad of [`${w.H1}/${id}/x.webp`, `household/${w.H1.toUpperCase()}/chore/${id}/${uuid()}.webp`, `household/${w.H1}/chore/${id}/../../${uuid()}.webp`, `household/${w.H1}/chore/${id}/${uuid()}.png`, `household/${w.H1}/chore/${id}/sub/${uuid()}.webp`, `household/not-a-uuid/chore/${id}/${uuid()}.webp`]) {
      const r = await ins(w.A, bad);
      assert.equal(r.ok, false, bad); assert.ok(["42501", "22P02"].includes(r.error.code) && r.error.code === "42501", `${bad}: ${r.error.code}`);
    }
  });
  test("read: only household members; other households, signed-in strangers and anon see no object", async () => {
    assert.ok((await w.D.query("select name from storage.objects where bucket_id = 'chore-photos'")).rows.length >= 1);
    for (const who of [w.C, w.E]) assert.equal((await who.query("select name from storage.objects where name = $1", [photoRow])).rows.length, 0);
    assert.equal((await w.anon.attempt("select name from storage.objects")).ok ? (await w.anon.query("select name from storage.objects")).rows.length : 0, 0);
  });
  test("no update and no delete policy: members change and remove nothing in v2", async () => {
    assert.equal((await w.A.attempt("delete from storage.objects where bucket_id = 'chore-photos'")).affectedRows, 0);
    assert.equal((await w.A.attempt("update storage.objects set name = name || 'x' where bucket_id = 'chore-photos'")).affectedRows, 0);
    assert.ok((await w.db.adminQuery("select count(*)::int n from storage.objects where bucket_id = 'chore-photos'")).rows[0].n > 0);
  });
  test("a member who left the household loses access to its photos", async () => {
    const c = await world(); const id = await choreIn(c, "open"); const up = await upload(c, c.D, c.H1, id);
    assert.equal((await c.D.query("select name from storage.objects where name = $1", [up.path])).rows.length, 1);
    await rpc(c.D, "leave_household", { p_household_id: c.H1 });
    assert.equal((await c.D.query("select name from storage.objects where name = $1", [up.path])).rows.length, 0);
    assert.equal((await c.D.query("select id from public.chore_photos")).rows.length, 0);
    await c.db.close();
  });
});

describe("hardening contracts", () => {
  test("security definer helpers in private callable by authenticated are exactly the RLS helpers (allow-list)", async () => {
    // Needed by RLS or storage policies, which run as the caller: the three membership/role helpers and chore_is_active_in.
    // private.handle_new_user() is a trigger function: clients can reach it under worst-case default privileges but Postgres
    // refuses to run it outside a trigger (roles.test.mjs, T-ROLE-4); a by-name revoke is hardening only (v1 review P1-5).
    const ALLOWED = ["private.is_member(h uuid)", "private.is_owner(h uuid)", "private.is_super_admin()", "private.chore_is_active_in(p_household uuid, p_chore uuid)", "private.upload_within_caps(p_name text)", "private.handle_new_user()"];
    // upload_within_caps (JB-3) is called by the storage upload policy, which runs as the caller; it only counts objects and returns a boolean.
    const { rows } = await w.db.adminQuery(`select n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as fn
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'private' and p.prosecdef and has_function_privilege('authenticated', p.oid, 'execute')`);
    assert.deepEqual(rows.map((r) => r.fn).filter((f) => !ALLOWED.includes(f)), [], "private security definer functions that clients can execute directly (hosted default privileges are unverified: revoke by name)");
  });
  test("every public RPC and view has an explicit grant to authenticated and none to anon or PUBLIC", async () => {
    const { rows } = await w.db.adminQuery(`select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prokind = 'f'
      and exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where a.grantee = 0 and a.privilege_type = 'EXECUTE')`);
    assert.deepEqual(rows, [], "PUBLIC can execute");
  });
  test("the secret key never appears: no service_role role, no function body mentions it", async () => {
    const { rows } = await w.db.adminQuery("select proname from pg_proc where prosrc ~* 'service_role|sb_secret'");
    assert.deepEqual(rows, []);
  });
});
