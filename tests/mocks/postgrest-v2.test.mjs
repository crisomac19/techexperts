// The database-backed Supabase mock serving the REAL v2 schema through real supabase-js: the calls the screens make
// (ADR 0005): RPCs, chore_board/my_household/household_fair_share views, chore_events, storage upload + download.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
import { createDb } from "../db/harness.mjs";
import { startSupabaseMock } from "./supabase.mjs";

let db, mock;
const as = async (who) => {
  const c = createClient(mock.url, mock.publishableKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await c.auth.signInWithPassword({ email: mock.seed.users[who].email, password: mock.password });
  assert.equal(error, null); return c;
};
before(async () => { db = await createDb(); mock = await startSupabaseMock({ db }); });
after(async () => { await mock.close(); await db.close(); });

test("create household, my_household, invite, partner redeems, add job, claim, photo upload, complete, verify, events, fair share", async () => {
  const a = await as("user"); const b = await as("admin");
  assert.deepEqual((await a.from("my_household").select("*")).data, []);
  const hid = (await a.rpc("create_household", { p_name: "Mock Home", p_timezone: "Europe/London", p_display_name: "Ana" })).data;
  assert.ok(hid);
  const mine = await a.from("my_household").select("*").single();
  assert.equal(mine.data.name, "Mock Home"); assert.equal(mine.data.member_count, 1);
  const inv = await a.rpc("create_invite", { p_household_id: hid });
  assert.equal(inv.error, null); const code = inv.data[0].code;
  assert.match(code, /^[0-9A-Z]{5}-[0-9A-Z]{5}$/);
  const red = await b.rpc("redeem_invite", { p_code: code.toLowerCase(), p_display_name: "Ben" });
  assert.equal(red.data.ok, true);
  assert.equal((await a.rpc("create_invite", { p_household_id: hid })).error, null);
  const id = crypto.randomUUID();
  const made = await a.rpc("create_chore", { p_household_id: hid, p_title: "Fix tap", p_id: id, p_category: "plumbing", p_due_on: "2027-01-10" });
  assert.equal(made.error, null); assert.equal(made.data.id, id);
  const board = await b.from("chore_board").select("id, title, status, urgency_band, urgency_rank, can_check").order("urgency_rank").order("due_on", { nullsFirst: false });
  assert.equal(board.data.length, 1);
  assert.equal((await b.rpc("claim_chore", { p_id: id })).data.status, "assigned");
  assert.equal((await a.rpc("claim_chore", { p_id: id })).error.message, "bad_state");
  const bytes = new Uint8Array([0xff, 0xd8, 1, 2, 3]);
  const path = `household/${hid}/chore/${id}/${crypto.randomUUID()}.jpg`;
  const up = await b.storage.from("chore-photos").upload(path, new Blob([bytes], { type: "image/jpeg" }), { contentType: "image/jpeg", upsert: false });
  assert.equal(up.error, null);
  const stored = await (await fetch(`${mock.url}/__mock/storage/objects`)).json();
  assert.equal(stored.length, 1); assert.equal(stored[0].hasExif, false); assert.equal(stored[0].format, "jpeg");
  assert.equal((await a.rpc("add_chore_photo", { p_id: id, p_kind: "before", p_photo_path: path })).error.message, "photo_missing", "uploaded by B, not A");
  const done = await b.rpc("complete_chore", { p_id: id, p_photo_path: path, p_note: "Washer" });
  assert.equal(done.error, null); assert.equal(done.data.status, "done");
  const dl = await a.storage.from("chore-photos").download(path);
  assert.deepEqual(new Uint8Array(await dl.data.arrayBuffer()), bytes);
  assert.equal((await b.rpc("verify_chore", { p_id: id })).error.message, "not_allowed");
  assert.equal((await a.rpc("verify_chore", { p_id: id })).data.status, "verified");
  const ev = await a.from("chore_events").select("event, actor_id").eq("chore_id", id).order("id");
  assert.deepEqual(ev.data.map((e) => e.event), ["created", "claimed", "done", "verified"]);
  const fs = await a.from("household_fair_share").select("display_name, completed_30d").order("display_name");
  assert.deepEqual(fs.data, [{ display_name: "Ana", completed_30d: 0 }, { display_name: "Ben", completed_30d: 1 }]);
  const photos = await a.from("chore_photos").select("kind, storage_path").eq("chore_id", id);
  assert.deepEqual(photos.data, [{ kind: "after", storage_path: path }]);
  // clients cannot write directly
  assert.equal((await a.from("chore_events").insert({ chore_id: id, household_id: hid, event: "verified" })).status, 403);
  assert.equal((await a.from("chores").update({ status: "verified" }).eq("id", id)).status, 403);
  // an outsider sees nothing
  await fetch(`${mock.url}/__mock/reset`, { method: "POST" });
  const c = await as("noProfile");
  assert.deepEqual((await c.from("chore_board").select("*")).data, []);
});
