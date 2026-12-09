// Shared setup for the v2 job-board DB tests (Quinn). Written from docs/adr/0005-v2-job-board.md, not from the
// migrations: where they differ, the test fails and that is a finding.
//
// World (fixed ids from harness USERS):
//   H1 "Home One"  : A (owner, creates most jobs), B (member, joined by invite), D (member, joined by invite)
//   Jobs: A creates; B is the doer (assignee) unless a test says otherwise; "verified" = B completed, D checked (ADR 0005 s10 Q1)
//   H2 "Home Two"  : C (owner)
//   E              : signed in, in no household
import crypto from "node:crypto";
import { createDb, USERS } from "./harness.mjs";

export { USERS };
export const { A, B, C, D } = USERS;
export const E = "ffffffff-0000-4000-8000-00000000000f";

const cast = (v) => (v !== null && typeof v === "object" ? JSON.stringify(v) : v);

/** Call a public function with named arguments as `who` (a harness session). Never throws. */
export async function rpc(who, fn, args = {}) {
  const keys = Object.keys(args);
  const sql = `select * from public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")})`;
  const r = await who.attempt(sql, keys.map((k) => cast(args[k])));
  if (!r.ok) return { ok: false, error: r.error.message, code: r.error.code, rows: [] };
  const row = r.rows[0] ?? null;
  // jsonb and scalar functions come back as a single column named after the function
  const value = row && Object.keys(row).length === 1 && fn in row ? row[fn] : row;
  return { ok: true, value, rows: r.rows, error: null };
}

export async function world({ migrations = true } = {}) {
  const db = await createDb({ migrations });
  for (const u of [A, B, C, D, E]) await db.createUser(u);
  const w = { db, A: db.as(A), B: db.as(B), C: db.as(C), D: db.as(D), E: db.as(E), anon: db.asAnon() };
  if (!migrations) return w;
  const h1 = await rpc(w.A, "create_household", { p_name: "Home One", p_timezone: "Europe/London", p_display_name: "Ana" });
  if (!h1.ok) throw new Error(`world: create_household failed: ${h1.error}`);
  w.H1 = h1.value;
  w.H2 = (await rpc(w.C, "create_household", { p_name: "Home Two", p_timezone: "America/New_York", p_display_name: "Cleo" })).value;
  for (const [who, name] of [[w.B, "Ben"], [w.D, "Dee"]]) {
    const inv = await rpc(w.A, "create_invite", { p_household_id: w.H1 });
    const red = await rpc(who, "redeem_invite", { p_code: inv.value.code, p_display_name: name });
    if (!red.value?.ok) throw new Error(`world: redeem failed: ${JSON.stringify(red)}`);
  }
  return w;
}

export const uuid = () => crypto.randomUUID();
export const photoPath = (household, chore, ext = "webp") => `household/${household}/chore/${chore}/${uuid()}.${ext}`;

/** Upload a photo object the way the Storage API does: an insert into storage.objects as the user, under the real policies. */
export async function upload(w, who, household, chore, ext = "webp") {
  const name = photoPath(household, chore, ext);
  const claims = who.claims;
  const r = await who.attempt("insert into storage.objects (bucket_id, name, owner, owner_id, metadata) values ('chore-photos', $1, $2::uuid, $2, $3::jsonb)",
    [name, claims.sub, JSON.stringify({ size: 1000, mimetype: ext === "jpg" ? "image/jpeg" : "image/webp" })]);
  return { ok: r.ok, path: name, error: r.error };
}

/** Make a chore in H1 and drive it to `state` through the RPCs. creator A, assignee B where the state needs one. */
export async function choreIn(w, state, over = {}) {
  const id = uuid();
  const assignee = ["assigned", "in_progress", "done", "reopened", "verified"].includes(state) ? B : null;
  const c = await rpc(w.A, "create_chore", { p_household_id: w.H1, p_title: `Job ${state}`, p_id: id, p_category: "plumbing", ...over });
  if (!c.ok) throw new Error(`choreIn(${state}) create: ${c.error}`);
  const step = async (who, fn, args = {}) => { const r = await rpc(who, fn, { p_id: id, ...args }); if (!r.ok) throw new Error(`choreIn(${state}) ${fn}: ${r.error}`); return r; };
  const complete = async (who) => { const up = await upload(w, who, w.H1, id); if (!up.ok) throw new Error(`upload: ${up.error.message}`); return step(who, "complete_chore", { p_photo_path: up.path }); };
  switch (state) {
    case "open": break;
    case "assigned": await step(w.A, "assign_chore", { p_assignee_id: assignee }); break;
    case "in_progress": await step(w.A, "assign_chore", { p_assignee_id: assignee }); await step(w.B, "start_chore"); break;
    case "done": await step(w.A, "assign_chore", { p_assignee_id: assignee }); await complete(w.B); break;
    case "reopened": await step(w.A, "assign_chore", { p_assignee_id: assignee }); await complete(w.B); await step(w.A, "reopen_chore", { p_reason: "Still dripping" }); break;
    case "verified": await step(w.A, "assign_chore", { p_assignee_id: assignee ?? B }); await complete(w.B); await step(w.D, "verify_chore"); break; // ADR 0005 s10 Q1: anyone but the doer checks
    case "needs_pro": await step(w.A, "mark_needs_pro"); break;
    case "cancelled": await step(w.A, "cancel_chore"); break;
    default: throw new Error(`unknown state ${state}`);
  }
  const row = (await w.db.adminQuery("select status, assignee_id from public.chores where id = $1", [id])).rows[0];
  if (row.status !== state) throw new Error(`choreIn: wanted ${state}, got ${row.status}`);
  return id;
}

export const chore = async (w, id) => (await w.db.adminQuery("select * from public.chores where id = $1", [id])).rows[0];
