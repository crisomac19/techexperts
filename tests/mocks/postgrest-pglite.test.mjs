// Self-test of the database-backed Supabase mock: real supabase-js against PostgREST/Storage slices on PGlite,
// with a toy schema (tests/mocks/fixtures/toy-schema.sql), so the layer is proven apart from the product schema.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { createDb } from "../db/harness.mjs";
import { startSupabaseMock, SEED_IDS } from "./supabase.mjs";

let db, mock, key;
const clientFor = async (who) => {
  const c = createClient(mock.url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await c.auth.signInWithPassword({ email: mock.seed.users[who].email, password: mock.password });
  assert.equal(error, null);
  return c;
};

before(async () => {
  db = await createDb();
  await db.admin(fs.readFileSync(new URL("./fixtures/toy-schema.sql", import.meta.url), "utf8"));
  mock = await startSupabaseMock({ db });
  key = mock.publishableKey;
});
after(async () => { await mock.close(); await db.close(); });

test("v1 contracts hold over HTTP on the real database: own profile only, writes refused, role set 'in SQL' is honoured", async () => {
  const user = await clientFor("user");
  const { data, error } = await user.from("profiles").select("id, role");
  assert.equal(error, null);
  assert.deepEqual(data, [{ id: SEED_IDS.user, role: "user" }]);
  const up = await user.from("profiles").update({ role: "super_admin" }).eq("id", SEED_IDS.user);
  assert.equal(up.status, 403);
  assert.equal(up.error.code, "42501");
  const admin = await clientFor("admin");
  assert.equal((await admin.from("profiles").select("role").single()).data.role, "super_admin");
  const live = await user.rpc("session_is_live");
  assert.equal(live.data, true);
  const factors = await admin.rpc("my_mfa_factors");
  assert.equal(factors.data.length, 1);
  assert.equal(JSON.stringify(factors.data).includes("secret"), false);
});

test("anon (publishable key only) is refused with 401, and private functions are not exposed over RPC", async () => {
  const anon = createClient(mock.url, key, { auth: { persistSession: false } });
  assert.equal((await anon.from("profiles").select("*")).status, 401);
  const user = await clientFor("user");
  const r = await user.schema("public").rpc("handle_new_user");
  assert.equal(r.status, 404);
  assert.equal(r.error.code, "PGRST202");
});

test("RPC create, RLS isolation between two users, insert/select/update/embeds/filters/order/count", async () => {
  const a = await clientFor("user"); const b = await clientFor("admin");
  const home = await a.rpc("toy_create_home", { p_name: "Home A" });
  assert.equal(home.error, null);
  const hid = home.data;
  const ins = await a.from("toy_jobs").insert([{ home_id: hid, title: "Fix tap", due_on: "2026-12-20" }, { home_id: hid, title: "Gutters", status: "claimed" }]).select();
  assert.equal(ins.status, 201, JSON.stringify(ins.error)); assert.equal(ins.data.length, 2);
  // B cannot see, insert or update
  assert.deepEqual((await b.from("toy_jobs").select("*")).data, []);
  const bi = await b.from("toy_jobs").insert({ home_id: hid, title: "sneaky" });
  assert.equal(bi.status, 403);
  const bu = await b.from("toy_jobs").update({ title: "x" }).eq("home_id", hid).select();
  assert.deepEqual(bu.data, []);
  // filters, order, count, single
  const open = await a.from("toy_jobs").select("title, due_on", { count: "exact" }).in("status", ["open"]).order("title", { ascending: false });
  assert.deepEqual(open.data, [{ title: "Fix tap", due_on: "2026-12-20" }]); assert.equal(open.count, 1);
  const or = await a.from("toy_jobs").select("title").or("status.eq.claimed,title.ilike.*tap*").order("title");
  assert.deepEqual(or.data.map((r) => r.title), ["Fix tap", "Gutters"]);
  assert.equal((await a.from("toy_jobs").select("id").eq("title", "nope").maybeSingle()).data, null);
  assert.equal((await a.from("toy_jobs").select("id").single()).error.code, "PGRST116");
  // update with return, to-one and to-many embeds
  const upd = await a.from("toy_jobs").update({ done: true }).eq("title", "Fix tap").select("title, done").single();
  assert.deepEqual(upd.data, { title: "Fix tap", done: true });
  const emb = await a.from("toy_homes").select("name, toy_jobs(title)").single();
  assert.equal(emb.data.name, "Home A"); assert.equal(emb.data.toy_jobs.length, 2);
  const one = await a.from("toy_jobs").select("title, toy_homes(name)").eq("title", "Gutters").single();
  assert.deepEqual(one.data, { title: "Gutters", toy_homes: { name: "Home A" } });
  // view with security_invoker applies the caller's RLS
  assert.equal((await a.from("toy_board").select("*")).data.length, 2);
  assert.equal((await b.from("toy_board").select("*")).data.length, 0);
  // table-returning rpc, void rpc, unknown rpc
  assert.deepEqual((await a.rpc("toy_counts", { p_ids: [hid] })).data, [{ home_id: hid, n: 2 }]);
  assert.equal((await a.rpc("toy_ping")).status, 204);
  assert.equal((await a.rpc("nope")).error.code, "PGRST202");
  // error mapping: unique/FK -> 409, bad column -> 400
  assert.equal((await a.from("toy_jobs").insert({ home_id: "11111111-1111-4111-8111-111111111111", title: "x" })).status, 403);
  assert.equal((await a.from("toy_jobs").select("nope")).status, 400);
});

test("storage: upload, download as a member, refused for a non-member, size and mime limits, duplicate", async () => {
  const a = await clientFor("user"); const b = await clientFor("admin");
  const hid = (await a.rpc("toy_create_home", { p_name: "Photos" })).data;
  const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
  const path = `${hid}/chore1/pic.jpg`;
  const up = await a.storage.from("toy-photos").upload(path, new Blob([bytes], { type: "image/jpeg" }), { upsert: false, contentType: "image/jpeg" });
  assert.equal(up.error, null);
  const dl = await a.storage.from("toy-photos").download(path);
  assert.equal(dl.error, null);
  assert.deepEqual(new Uint8Array(await dl.data.arrayBuffer()), bytes);
  assert.ok((await b.storage.from("toy-photos").download(path)).error, "non-member must not download");
  const bUp = await b.storage.from("toy-photos").upload(`${hid}/chore1/b.jpg`, new Blob([bytes], { type: "image/jpeg" }), { contentType: "image/jpeg" });
  assert.ok(bUp.error, "non-member must not upload");
  assert.match(String(bUp.error.message), /row-level security/);
  const dup = await a.storage.from("toy-photos").upload(path, new Blob([bytes], { type: "image/jpeg" }), { contentType: "image/jpeg" });
  assert.match(String(dup.error?.message), /already exists/);
  const big = await a.storage.from("toy-photos").upload(`${hid}/chore1/big.jpg`, new Blob([new Uint8Array(2000)], { type: "image/jpeg" }), { contentType: "image/jpeg" });
  assert.match(String(big.error?.message), /maximum allowed size/);
  const png = await a.storage.from("toy-photos").upload(`${hid}/chore1/x.png`, new Blob([bytes], { type: "image/png" }), { contentType: "image/png" });
  assert.match(String(png.error?.message), /mime type/);
  const anonDl = await createClient(mock.url, key, { auth: { persistSession: false } }).storage.from("toy-photos").download(path);
  assert.ok(anonDl.error);
  // signed URL works for the holder of the token, expires by token
  const signed = await a.storage.from("toy-photos").createSignedUrl(path, 60);
  assert.equal(signed.error, null);
  assert.equal((await fetch(signed.data.signedUrl)).status, 200);
  assert.equal((await fetch(signed.data.signedUrl.replace(/token=[^&]+/, "token=bad"))).status, 400);
});

test("/__mock/reset empties application data and storage, and re-seeds users", async () => {
  await fetch(`${mock.url}/__mock/reset`, { method: "POST" });
  const a = await clientFor("user");
  assert.deepEqual((await a.from("toy_homes").select("*")).data, []);
  assert.equal((await a.storage.from("toy-photos").list("")).data.length, 0);
});
