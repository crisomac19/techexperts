// Real Postgres for SQL and RLS tests, no network service (Quinn). PGlite = Postgres compiled to WASM, in-process.
//
//   import { createDb, USERS } from "./harness.mjs";
//   const db = await createDb();                      // emulation + every file in supabase/migrations, in order
//   const a = db.as(USERS.A);                         // a signed-in user (role authenticated, JWT claims set)
//   await a.query("select * from public.profiles");   // runs in its own transaction, committed
//   (await db.as(USERS.B).attempt("update ...")).error.code   // '42501'
//   await db.asAnon().attempt("select ...");          // role anon, no claims
//   await db.admin("insert into auth.users ...");     // as the migration owner (superuser): the SQL editor
//   await db.close();
//
// What it emulates (tests/db/supabase-emulation.sql): roles anon/authenticated (no service_role, D11/D17), the
// default privileges Supabase puts on `public`, auth.uid()/jwt()/role() driven by the per-request settings,
// auth.users/sessions/mfa_factors, storage.buckets/objects + foldername()/filename()/extension(), `extensions`
// schema with pgcrypto. What it does NOT emulate: GoTrue, the Storage API server, PostgREST (see
// tests/mocks/postgrest-pglite.mjs for the HTTP layer), pg_net/pg_cron, realtime, other extensions.
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
export const REPO = path.resolve(here, "../..");
// MIGRATIONS_DIR (env) points the suite at a mutated copy to prove the tests can fail (mutation checks only).
export const MIGRATIONS_DIR = process.env.MIGRATIONS_DIR ? path.resolve(process.env.MIGRATIONS_DIR) : path.join(REPO, "supabase", "migrations");
/** The last migration the owner has already run in production (v1). Later files must be re-runnable. */
export const V1_LAST_MIGRATION = "20261208120000_private_anon_revoke_and_not_after.sql";

/** Fixed ids so failures read the same on every run. */
export const USERS = Object.freeze({
  A: "aaaaaaaa-0000-4000-8000-00000000000a", // household 1 owner
  B: "bbbbbbbb-0000-4000-8000-00000000000b", // household 1 partner, or an outsider, per test
  C: "cccccccc-0000-4000-8000-00000000000c", // household 2 owner (outsider to household 1)
  D: "dddddddd-0000-4000-8000-00000000000d", // signed in, no household
  ADMIN: "eeeeeeee-0000-4000-8000-00000000000e", // super_admin (set in SQL by the test, as the owner would)
});

export function listMigrations(dir = MIGRATIONS_DIR) {
  return fs.readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
}

/** Claims as the hosted project issues them (see tests/mocks/supabase.mjs accessToken). */
export function claimsFor(userId, over = {}) {
  const now = Math.floor(Date.now() / 1000);
  return {
    iss: "http://127.0.0.1:54321/auth/v1", aud: "authenticated", sub: userId, iat: now, exp: now + 3600,
    email: `${String(userId).slice(0, 8)}@hearthlist.test`, phone: "", role: "authenticated", aal: "aal1",
    amr: [{ method: "password", timestamp: now }], session_id: "00000000-0000-4000-8000-000000000000",
    is_anonymous: false, app_metadata: {}, user_metadata: {}, ...over,
  };
}

function shapeError(e) {
  return { code: e?.code ?? null, message: String(e?.message ?? e), detail: e?.detail ?? null, hint: e?.hint ?? null, severity: e?.severity ?? null };
}

export async function createDb({ migrations = true, upTo = null, dir = MIGRATIONS_DIR } = {}) {
  const pg = new PGlite({ extensions: { pgcrypto } });
  await pg.waitReady;
  await pg.exec("create schema if not exists extensions; create extension if not exists pgcrypto schema extensions;");
  await pg.exec(fs.readFileSync(path.join(here, "supabase-emulation.sql"), "utf8"));
  // Hosted default: "$user", public, extensions. Lets migrations call digest() unqualified, as they could there.
  await pg.exec('set search_path to "$user", public, extensions');
  const notices = [];

  /** Run one SQL file as the owner. Returns the file name. */
  async function applyFile(file) {
    const sql = fs.readFileSync(path.join(dir, file), "utf8");
    try { await pg.exec(sql); } catch (e) { e.message = `${file}: ${e.message}`; throw e; }
    return file;
  }
  async function applyMigrations({ only = null } = {}) {
    const applied = [];
    for (const f of listMigrations(dir)) {
      if (upTo && f > upTo) break;
      if (only && !only(f)) continue;
      applied.push(await applyFile(f));
    }
    return applied;
  }
  if (migrations) await applyMigrations();

  const txRole = (role) => `set local role ${role}`;

  /** A session: run SQL "as" a role with claims. Every call is its own transaction unless you use tx(). */
  function session(role, claims) {
    const setup = async (tx) => {
      await tx.exec(txRole(role));
      if (claims) {
        await tx.query("select set_config('request.jwt.claims', $1, true), set_config('request.jwt.claim.sub', $2, true), set_config('request.jwt.claim.role', $3, true)",
          [JSON.stringify(claims), claims.sub ?? "", claims.role ?? ""]);
      }
    };
    const run = async (sql, params, { commit }) => {
      let out; let err;
      await pg.transaction(async (tx) => {
        await setup(tx);
        try { out = await tx.query(sql, params); } catch (e) { err = e; }
        if (err || !commit) await tx.rollback();
      });
      if (err) throw err;
      return out;
    };
    return {
      role, claims,
      /** Run and COMMIT. Throws a Postgres error (has .code). */
      query: (sql, params = []) => run(sql, params, { commit: true }),
      /** Run and ROLL BACK: look without touching. */
      peek: (sql, params = []) => run(sql, params, { commit: false }),
      /** Like query() but never throws: {ok, rows, affectedRows, error:{code,message}}. Commits on success. */
      async attempt(sql, params = []) {
        try { const r = await run(sql, params, { commit: true }); return { ok: true, rows: r.rows, affectedRows: r.affectedRows ?? 0, error: null }; }
        catch (e) { return { ok: false, rows: [], affectedRows: 0, error: shapeError(e) }; }
      },
      /** Several statements in one transaction as this user. fn(q) with q(sql, params). Commits unless fn throws. */
      async tx(fn) {
        let result;
        await pg.transaction(async (tx) => {
          await setup(tx);
          result = await fn((sql, params = []) => tx.query(sql, params));
        });
        return result;
      },
    };
  }

  const db = {
    pg, notices,
    /** As the owner of the migrations (superuser, bypasses RLS): the SQL editor, or what a test seeds with. */
    admin: (sql, params = []) => (params.length ? pg.query(sql, params) : pg.exec(sql).then((r) => r.at(-1) ?? { rows: [] })),
    adminQuery: (sql, params = []) => pg.query(sql, params),
    /** Signed-in user. `userId` string or a full claims object. Extra claim overrides via `over` (aal, amr, session_id ...). */
    as: (user, over = {}) => session("authenticated", typeof user === "string" ? claimsFor(user, over) : { ...claimsFor(user.sub), ...user, ...over }),
    asAnon: () => session("anon", { role: "anon" }),
    applyFile, applyMigrations, listMigrations: () => listMigrations(dir),
    /** Create the auth.users row the way GoTrue would; the signup trigger then makes the profile. */
    async createUser(id, { email = `${id.slice(0, 8)}@hearthlist.test`, meta = {}, appMeta = { provider: "email" } } = {}) {
      await pg.query("insert into auth.users (id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data) values ($1, 'authenticated', 'authenticated', $2, now(), $3::jsonb, $4::jsonb)",
        [id, email, JSON.stringify(appMeta), JSON.stringify(meta)]);
      return id;
    },
    async createSession(userId, { id = crypto.randomUUID(), notAfter = null } = {}) {
      await pg.query("insert into auth.sessions (id, user_id, not_after) values ($1, $2, $3)", [id, userId, notAfter]);
      return id;
    },
    /** Delete all rows in public tables (cascade), storage.objects/buckets-less, auth.* : a clean slate between tests, keeps the schema. */
    async reset() {
      const { rows } = await pg.query("select format('%I.%I', schemaname, tablename) t from pg_tables where schemaname = 'public'");
      if (rows.length) await pg.exec(`truncate ${rows.map((r) => r.t).join(", ")}, storage.objects, auth.sessions, auth.mfa_factors, auth.users cascade`);
      else await pg.exec("truncate storage.objects, auth.sessions, auth.mfa_factors, auth.users cascade");
    },
    close: () => pg.close(),
  };
  return db;
}
