// v2.3 Job notifications: what the page sends after assign and done, and what the OneSignal mock receives (ADR 0007 sections 1, 2, 9; flow scenarios 12 to 16;
// security review T-NT-2, T-NT-3, T-NT-6, T-NT-7 end to end). The page, the Supabase mock on real migrations, the real notify function and the OneSignal
// mock are all real; the SDK and the system permission are stubbed (tests/e2e/helpers/notify.mjs). Two browser contexts are two people on two devices.
import { test, expect } from "@playwright/test";
import { resetMocks, onesignalRequests, onesignalDeliveries, scriptOnesignal, supabaseRequests } from "../helpers/mock.mjs";
import { makeUser, logIn, createHousehold, makeInvite, joinWithCode, openJob, jpegFile, gpsJpeg } from "../helpers/v2.mjs";
import { device, pair, resetOnesignal, createJobFor, assignTo, jobIdOf, waitForOneSignal, settle } from "../helpers/notify.mjs";

test.beforeEach(async () => { await resetMocks(); });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

async function finishWithPhoto(page) {
  await page.getByRole("button", { name: "Mark done" }).click();
  const d = page.getByRole("dialog", { name: "Mark done" });
  await d.getByLabel("Choose photo").setInputFiles(jpegFile(await gpsJpeg(page, { w: 800, h: 600 })));
  await d.getByRole("button", { name: "Mark done" }).click();
  await expect(d).toBeHidden();
}

test.describe("assigned and done alerts, from two people on two devices", () => {
  test("Sam assigns Alex a job: ONE call to /api/notify with only the job id and the event; the mock receives exactly one request to Alex, with Wren's text and the job link", async ({ browser }, info) => {
    const t = await pair(browser, info.project.use);
    const title = "Clean the gutters";
    const id = await createJobFor(t.a.page, title, undefined);
    await assignTo(t.a.page, "Alex");
    const reqs = await waitForOneSignal(1);
    await settle(t.a.page);
    expect((await onesignalRequests()).length, "exactly one OneSignal request for one assignment").toBe(1);
    const call = t.a.calls.filter((c) => c.path === "/api/notify");
    expect(call).toHaveLength(1);
    expect(call[0].body, "the page sends the job id and the event, nothing else").toEqual({ chore_id: id, event: "assigned" });
    expect(call[0].auth).toBe(true);
    expect(call[0].json).toEqual({ result: "ok" });
    const r = reqs[0];
    expect(r.valid, r.errors.join("; ")).toBe(true);
    expect(r.authKind).toBe("Key");
    expect(r.body.include_aliases.external_id).toEqual([t.alex.id]);
    expect(r.body.headings.en).toBe("Sam gave you a job");
    expect(r.body.contents.en).toBe(title);
    expect(r.body.url).toBe(`https://hearthlist.example/app/job/?id=${id}`);
    expect(r.body.web_push_topic).toBe(`assigned:${id}`);
    expect(r.body.ttl).toBe(86400);
    expect(r.body.idempotency_key).toMatch(UUID);
    expect(Object.keys(r.body).sort()).toEqual(["app_id", "contents", "headings", "idempotency_key", "include_aliases", "target_channel", "ttl", "url", "web_push_topic"]);
    expect(JSON.stringify(r.body)).not.toContain(t.sam.id);
    await t.close();
  });

  test("creating a job for someone else in the Add job sheet is an assigned alert too; creating one for yourself, claiming one and handing one back send nothing", async ({ browser }, info) => {
    const t = await pair(browser, info.project.use);
    await createJobFor(t.a.page, "For Alex at creation", "Alex");
    const first = await waitForOneSignal(1);
    expect(first[0].body.headings.en).toBe("Sam gave you a job");
    expect(first[0].body.include_aliases.external_id).toEqual([t.alex.id]);
    const base = (await onesignalRequests()).length;
    // for yourself, at creation
    await createJobFor(t.a.page, "For Sam herself", "Me");
    // claim: Alex claims a job nobody has
    await createJobFor(t.a.page, "Nobody has this", undefined);
    await t.b.page.goto("/app/");
    await t.b.page.getByTestId("job-card").filter({ hasText: "Nobody has this" }).getByRole("button", { name: /^Claim/ }).click();
    await expect(t.b.page.locator("#toasts").getByText(/On your list: Nobody has this/)).toBeVisible();
    // hand back what Alex was given
    await t.b.page.goto("/app/");
    await t.b.page.getByTestId("job-card").filter({ hasText: "For Alex at creation" }).getByRole("link").click();
    await t.b.page.getByRole("button", { name: "Hand back" }).click();
    await expect(t.b.page.locator("#toasts").getByText("Handed back to the board.")).toBeVisible();
    await settle(t.a.page, 800);
    expect((await onesignalRequests()).length, "no request for self-assign, claim or hand back").toBe(base);
    expect(t.a.calls.length + t.b.calls.length, "and the page did not even call /api/notify for them").toBe(1);
    await t.close();
  });

  test("Alex finishes Sam's job: ONE request to Sam only (never Alex), 'Alex finished a job' and 'Title. Review it.', the done topic", async ({ browser }, info) => {
    const t = await pair(browser, info.project.use);
    const title = "Fix the tap";
    const id = await createJobFor(t.a.page, title, "Alex");
    await waitForOneSignal(1);
    await resetOnesignal(); // forget the assigned alert, keep the database
    await openJob(t.b.page, title);
    await finishWithPhoto(t.b.page);
    const reqs = await waitForOneSignal(1);
    await settle(t.b.page);
    expect((await onesignalRequests()).length).toBe(1);
    const call = t.b.calls.filter((c) => c.path === "/api/notify");
    expect(call).toHaveLength(1);
    expect(call[0].body).toEqual({ chore_id: id, event: "done" });
    const r = reqs[0];
    expect(r.valid, r.errors.join("; ")).toBe(true);
    expect(r.body.include_aliases.external_id).toEqual([t.sam.id]);
    expect(r.body.include_aliases.external_id).not.toContain(t.alex.id);
    expect(r.body.headings.en).toBe("Alex finished a job");
    expect(r.body.contents.en).toBe(`${title}. Review it.`);
    expect(r.body.web_push_topic).toBe(`done:${id}`);
    expect(r.body.url).toBe(`https://hearthlist.example/app/job/?id=${id}`);
    await t.close();
  });

  test("the creator finishes her own job in a three-person household: the two others get ONE request that names both, and she gets none (scenario 14)", async ({ browser }, info) => {
    const t = await pair(browser, info.project.use);
    const third = await makeUser("cleo");
    const { code } = await makeInvite(t.a.page);
    const c = await device(browser, { project: info.project.use });
    await logIn(c.page, third); await joinWithCode(c.page, code, "Cleo"); await c.page.waitForURL((u) => u.pathname === "/app/");
    const title = "Sam does it herself";
    await createJobFor(t.a.page, title, "Me");
    await finishWithPhoto(t.a.page);
    const reqs = await waitForOneSignal(1);
    await settle(t.a.page);
    expect((await onesignalRequests()).length, "one request for the whole group").toBe(1);
    expect(reqs[0].valid, reqs[0].errors.join("; ")).toBe(true);
    expect([...reqs[0].body.include_aliases.external_id].sort()).toEqual([t.alex.id, third.id].sort());
    expect(reqs[0].body.include_aliases.external_id).not.toContain(t.sam.id);
    expect(reqs[0].body.headings.en).toBe("Sam finished a job");
    await c.close(); await t.close();
  });

  test("a household of one sends nothing, and the page does not even call /api/notify (scenario 15)", async ({ browser }, info) => {
    const sam = await makeUser("solo");
    const a = await device(browser, { project: info.project.use });
    await logIn(a.page, sam);
    await createHousehold(a.page, { name: "Just me", me: "Sam" });
    await createJobFor(a.page, "My own job", "Me");
    await finishWithPhoto(a.page);
    await settle(a.page, 800);
    expect(a.calls).toHaveLength(0);
    expect(await onesignalRequests()).toHaveLength(0);
    await a.close();
  });

  test("long inputs: a 40-character name and a 120-character title give a heading of at most 55 and a body of at most 112, cut at a word with an ellipsis (scenario 16)", async ({ browser }, info) => {
    const sam = await makeUser("longname"), alex = await makeUser("alexl");
    const a = await device(browser, { project: info.project.use }), b = await device(browser, { project: info.project.use });
    const longName = "Bartholomew-Alexander Featherstonehaugh-Q"; // 41? trimmed below
    const name40 = longName.slice(0, 40);
    await logIn(a.page, sam); await createHousehold(a.page, { name: "Our home", me: name40 });
    const { code } = await makeInvite(a.page);
    await logIn(b.page, alex); await joinWithCode(b.page, code, "Alex"); await b.page.waitForURL((u) => u.pathname === "/app/");
    const title = `${"Replace the weatherstripping around the back door frame and ".repeat(2)}and then some`.slice(0, 120);
    expect(Array.from(title).length).toBe(120);
    await createJobFor(a.page, title, "Alex");
    const [r] = await waitForOneSignal(1);
    expect(r.valid, r.errors.join("; ")).toBe(true);
    expect(Array.from(r.body.headings.en).length).toBeLessThanOrEqual(55);
    expect(Array.from(r.body.contents.en).length).toBeLessThanOrEqual(100);
    expect(r.body.contents.en.endsWith("…")).toBe(true);
    expect(r.body.contents.en).not.toMatch(/\s…$/);
    await a.close(); await b.close();
  });

  test("a title with braces and a bidi override is cleaned on the way out: the mock (which refuses unsafe text) accepts it, and the text has none of them (T-NT-7)", async ({ browser }, info) => {
    const t = await pair(browser, info.project.use);
    await createJobFor(t.a.page, "{{ leak }} fix ‮gnirts", "Alex");
    const [r] = await waitForOneSignal(1);
    expect(r.valid, r.errors.join("; ")).toBe(true);
    expect(r.body.contents.en).toBe("leak fix gnirts");
    await t.close();
  });
});

test.describe("what the caller can and cannot learn, and what survives failures", () => {
  test("an opted-out recipient, a recipient with no device, and a real send give the page the SAME answer { result: ok } (T-NT-6); only the mock tells them apart", async ({ browser }, info) => {
    const t = await pair(browser, info.project.use);
    const answers = [];
    await createJobFor(t.a.page, "Sent job", "Alex");
    await waitForOneSignal(1);
    await scriptOnesignal({ mode: "no_subscribers", times: 1 });
    await createJobFor(t.a.page, "No device job", "Alex");
    await expect.poll(() => t.a.calls.length).toBe(2);
    // Alex switches the assigned alert off through the real RPC (the Account switches are covered in notify-account.spec)
    const sb = await t.b.page.evaluate(() => Object.keys(localStorage).find((k) => /^sb-.*-auth-token$/.test(k)));
    expect(sb).toBeTruthy();
    const { pg } = await import("../helpers/v2.mjs").then((m) => ({ pg: m.adminSql }));
    await pg(`insert into public.notification_prefs (user_id, push_assigned, push_done) values ('${t.alex.id}', false, true) on conflict (user_id) do update set push_assigned = false`);
    await createJobFor(t.a.page, "Opted out job", "Alex");
    await expect.poll(() => t.a.calls.length).toBe(3);
    for (const c of t.a.calls) answers.push([c.status, JSON.stringify(c.json)]);
    expect(new Set(answers.map((a) => a.join(" "))).size, `three different outcomes, one answer: ${JSON.stringify(answers)}`).toBe(1);
    expect(answers[0]).toEqual([200, '{"result":"ok"}']);
    expect((await onesignalDeliveries()).length, "only the first job was delivered").toBe(1);
    await t.close();
  });

  test("OneSignal failures never show on screen and never retry inside the function: a scripted 500 gives the page a 502 and the board still shows the assignment", async ({ browser }, info) => {
    const t = await pair(browser, info.project.use);
    await scriptOnesignal({ mode: "500", times: 1 });
    await createJobFor(t.a.page, "Fails upstream", undefined);
    await assignTo(t.a.page, "Alex");
    await expect.poll(() => t.a.calls.length).toBe(1);
    expect(t.a.calls[0].status).toBe(502);
    expect(t.a.calls[0].json).toEqual({ error: "upstream_error" });
    await expect(t.a.page.locator("#toasts").getByText("Assigned to Alex.")).toBeVisible();
    expect((await onesignalRequests()).filter((r) => r.status === 500), "one attempt, no retry in the function").toHaveLength(1);
    await t.close();
  });

  test("the 502 is kept for the one retry on the next load, with the SAME idempotency key: one delivery in the end (ADR 0007 section 2)", async ({ browser }, info) => {
    const t = await pair(browser, info.project.use);
    await scriptOnesignal({ mode: "500", times: 1 });
    await createJobFor(t.a.page, "Retry me", undefined);
    await assignTo(t.a.page, "Alex");
    await expect.poll(() => t.a.calls.length).toBe(1);
    const pending = await t.a.page.evaluate(() => JSON.parse(localStorage.getItem("hl.data.notify.pending.v1") || "[]"));
    expect(pending, "502 keeps the entry").toHaveLength(1);
    await t.a.page.reload();
    await expect.poll(() => t.a.calls.length, { message: "the reload re-sends once" }).toBe(2);
    expect(t.a.calls[1].status).toBe(200);
    const reqs = await onesignalRequests();
    expect(reqs.filter((r) => r.valid)).toHaveLength(2);
    expect(new Set(reqs.filter((r) => r.valid).map((r) => r.body.idempotency_key)).size, "both attempts carry one key").toBe(1);
    expect(await onesignalDeliveries()).toHaveLength(1);
    expect(await t.a.page.evaluate(() => localStorage.getItem("hl.data.notify.pending.v1"))).toBeNull();
    await t.close();
  });

  test("going offline right after the change, then back online within 10 minutes: one request with one key", async ({ browser }, info) => {
    const t = await pair(browser, info.project.use);
    await createJobFor(t.a.page, "Offline blip", undefined);
    t.a.mode = "abort"; // the network drops for /api/notify only, as if the phone lost signal right after the RPC
    await assignTo(t.a.page, "Alex");
    await expect.poll(() => t.a.calls.filter((c) => c.aborted).length).toBeGreaterThanOrEqual(1);
    expect(await onesignalRequests()).toHaveLength(0);
    t.a.mode = "pass";
    await t.a.page.reload();
    const reqs = await waitForOneSignal(1);
    await settle(t.a.page, 600);
    expect((await onesignalRequests()).length).toBe(1);
    expect(reqs[0].body.include_aliases.external_id).toEqual([t.alex.id]);
    expect((await onesignalDeliveries())).toHaveLength(1);
    await t.close();
  });

  test("a stale pending entry (older than 10 minutes) is dropped on load and sends nothing", async ({ browser }, info) => {
    const t = await pair(browser, info.project.use);
    const id = await createJobFor(t.a.page, "Too late", undefined);
    await t.a.page.evaluate((jid) => localStorage.setItem("hl.data.notify.pending.v1", JSON.stringify([{ chore_id: jid, event: "assigned", at: Date.now() - 11 * 60 * 1000, tries: 1 }])), id);
    await t.a.page.reload();
    await settle(t.a.page, 800);
    expect(t.a.calls).toHaveLength(0);
    expect(await t.a.page.evaluate(() => localStorage.getItem("hl.data.notify.pending.v1"))).toBeNull();
    await t.close();
  });

  test("no event, no alert: calling /api/notify for a job nobody just assigned is 409, and a job from another household is 404 with the same body as a missing one (T-NT-2, T-NT-3)", async ({ browser }, info) => {
    const t = await pair(browser, info.project.use);
    const id = await createJobFor(t.a.page, "Quiet job", undefined);
    const token = await t.a.page.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => /^sb-.*-auth-token$/.test(k)))).access_token);
    const post = (body, tok = token) => t.a.page.evaluate(async ({ body, tok }) => { const r = await fetch("/api/notify", { method: "POST", headers: { authorization: `Bearer ${tok}`, "content-type": "application/json" }, body: JSON.stringify(body) }); return [r.status, await r.text()]; }, { body, tok });
    expect((await post({ chore_id: id, event: "assigned" }))[0], "created with nobody: there is no assigned event").toBe(409);
    expect((await post({ chore_id: id, event: "done" }))[0]).toBe(409);
    const stranger = await makeUser("stranger");
    const s = await device(browser, { project: info.project.use });
    await logIn(s.page, stranger); await createHousehold(s.page, { name: "Other home", me: "Eve" });
    const stok = await s.page.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => /^sb-.*-auth-token$/.test(k)))).access_token);
    const foreign = await post({ chore_id: id, event: "assigned" }, stok);
    const missing = await post({ chore_id: "00000000-0000-4000-8000-000000000009", event: "assigned" }, stok);
    expect(foreign).toEqual(missing);
    expect(foreign[0]).toBe(404);
    expect((await post({ chore_id: id, event: "assigned", recipients: [stranger.id], title: "evil", external_id: stranger.id }))[0], "extra fields change nothing: still no event").toBe(409);
    expect(await onesignalRequests()).toHaveLength(0);
    await s.close(); await t.close();
  });

  test("the kill switch (NOTIFY_ENABLED=false) answers 503 before any RPC or OneSignal call, and the page shows nothing about it", async ({ browser }, info) => {
    const t = await pair(browser, info.project.use, { a: { hostEnv: { NOTIFY_ENABLED: "false" } } });
    await createJobFor(t.a.page, "Switch off", undefined);
    await assignTo(t.a.page, "Alex");
    await expect.poll(() => t.a.calls.length).toBe(1);
    expect(t.a.calls[0].status).toBe(503);
    expect(await onesignalRequests()).toHaveLength(0);
    expect((await supabaseRequests()).filter((r) => /notify_begin/.test(r.path ?? r.url ?? "")), "no RPC was made").toHaveLength(0);
    await expect(t.a.page.locator("#toasts").getByText("Assigned to Alex.")).toBeVisible();
    await t.close();
  });
});
