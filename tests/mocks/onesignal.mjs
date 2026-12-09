// OneSignal "Create message" mock for v2.3 Job notifications (ADR 0007 sections 2 and 9). Test use only.
//
//   POST /notifications?c=push     the one call netlify/lib/onesignal.mjs makes
//
// Behaves like OneSignal where it matters to us, and is STRICTER than OneSignal on purpose: it refuses (400) any body that is not exactly
// what ADR 0007 section 2 says Hearthlist sends, so a widened payload (a new targeting field, `data`, an image, a template, a second
// language, a recipient that is not a UUID) fails every test that reaches it.
//   - Authorization must be `Key <something>` (401 for Basic, Bearer or nothing). The key is never stored, only its kind and "a key was sent".
//   - Query must be c=push.
//   - Body: exactly these nine fields, nothing else:
//       app_id (UUID) · target_channel "push" · include_aliases { external_id: [1 to 50 distinct UUIDs] } (no other alias label)
//       headings { en } · contents { en } (non-empty strings; no braces, controls, bidi or zero-width characters: NT-SEC-5 b; at most 60 and 120 code points)
//       url (https, no credentials, path /app/job/ and the query exactly ?id=<uuid>, no fragment) · web_push_topic (`assigned:<uuid>` or `done:<uuid>`,
//       the uuid equal to the url's, at most 64 characters) · ttl (integer 1 to 86400) · idempotency_key (an RFC 9562 UUID)
//   - Idempotency, as OneSignal documents it: a second request with the same key inside the window sends nothing and returns the SAME id.
//     Every request is recorded; `deduped: true` marks the repeats, and /__mock/deliveries lists only the first request per key.
//   - Success is 200 { id, external_id: <the key> }.
//
// Scripted answers (POST /__mock/script { mode, times?, delayMs?, only? }), applied only AFTER the request has passed validation:
//   no_subscribers  200 { id: "", errors: ["All included players are not subscribed"] }     (valid request, nobody to send to)
//   invalid_aliases 200 { id, errors: { invalid_aliases: { external_id: [first recipient] } } }  (sent, one recipient skipped)
//   400, 401, 403, 429, 500   the same status with a JSON error body      badjson  200 with a body that is not JSON
//   delay           wait delayMs (default 6000) and then answer as normal (used to prove the function's own timeout)
// Control (the mock is a test-only server on 127.0.0.1; never reachable in production):
//   GET /__mock/requests     [{ seq, at, method, path, query, authKind, keyPresent, valid, errors, body, deduped, scripted, status, id }]
//   GET /__mock/deliveries   one entry per distinct idempotency_key that was accepted: { key, id, body, count }
//   POST /__mock/script      DELETE-like: { mode: null } clears        POST /__mock/reset

import "./lib/tripwire.mjs";
import crypto from "node:crypto";
import { listen, readBody, sendJson } from "./lib/http.mjs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const UUID_9562 = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const ALLOWED = new Set(["app_id", "target_channel", "include_aliases", "headings", "contents", "url", "web_push_topic", "ttl", "idempotency_key"]);
// Braces (Liquid), C0/C1 controls, bidi controls, zero-width characters, line and paragraph separators: none may reach a lock screen (NT-SEC-5 b).
const UNSAFE_TEXT = /[{}\p{Cc}\p{Zl}\p{Zp}​-‏‪-‮⁠⁦-⁩﻿]/u;
const cps = (s) => Array.from(s).length;
export const MAX_BODY_BYTES = 8 * 1024;
export const HEADING_MAX = 60; // Wren section 9: title up to 60
export const CONTENT_MAX = 120; // body up to 120
export const MAX_RECIPIENTS = 50;

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/** Every reason a body is outside ADR 0007 section 2 (empty array = valid). Exported for the self-test. */
export function validateBody(b) {
  const errs = [];
  if (!isObj(b)) return ["body is not a JSON object"];
  for (const k of Object.keys(b)) if (!ALLOWED.has(k)) errs.push(`field not in ADR 0007 section 2: ${k}`);
  for (const k of ALLOWED) if (!(k in b)) errs.push(`missing field: ${k}`);
  if ("app_id" in b && !(typeof b.app_id === "string" && UUID.test(b.app_id))) errs.push("app_id is not a lower-case UUID");
  if ("target_channel" in b && b.target_channel !== "push") errs.push('target_channel must be "push"');
  if ("include_aliases" in b) {
    const a = b.include_aliases;
    if (!isObj(a)) errs.push("include_aliases is not an object");
    else {
      for (const k of Object.keys(a)) if (k !== "external_id") errs.push(`include_aliases label not allowed: ${k}`);
      const ids = a.external_id;
      if (!Array.isArray(ids) || ids.length < 1 || ids.length > MAX_RECIPIENTS) errs.push(`include_aliases.external_id must hold 1 to ${MAX_RECIPIENTS} ids`);
      else {
        if (!ids.every((x) => typeof x === "string" && UUID.test(x))) errs.push("include_aliases.external_id holds a non-UUID");
        if (new Set(ids).size !== ids.length) errs.push("include_aliases.external_id holds a duplicate");
      }
    }
  }
  for (const f of ["headings", "contents"]) {
    if (!(f in b)) continue;
    const v = b[f], max = f === "headings" ? HEADING_MAX : CONTENT_MAX;
    if (!isObj(v)) { errs.push(`${f} is not an object`); continue; }
    for (const k of Object.keys(v)) if (k !== "en") errs.push(`${f} language not allowed: ${k}`);
    if (typeof v.en !== "string" || v.en.trim() === "") errs.push(`${f}.en must be a non-empty string`);
    else {
      if (UNSAFE_TEXT.test(v.en)) errs.push(`${f}.en holds a brace, control, bidi or zero-width character`);
      if (cps(v.en) > max) errs.push(`${f}.en is over ${max} characters`);
      if (v.en !== v.en.trim() || /\s{2,}/.test(v.en)) errs.push(`${f}.en has untrimmed or doubled whitespace`);
    }
  }
  let urlId = null;
  if ("url" in b) {
    try {
      const u = new URL(b.url);
      if (u.protocol !== "https:") errs.push("url is not https");
      if (u.username || u.password) errs.push("url holds credentials");
      if (u.pathname !== "/app/job/") errs.push("url path is not /app/job/");
      const q = [...u.searchParams.keys()];
      urlId = u.searchParams.get("id");
      if (q.length !== 1 || q[0] !== "id" || !UUID.test(urlId ?? "")) errs.push("url query is not exactly ?id=<uuid>");
      if (u.hash) errs.push("url has a fragment");
    } catch { errs.push("url is not a URL"); }
  }
  if ("web_push_topic" in b) {
    const m = typeof b.web_push_topic === "string" ? /^(assigned|done):([0-9a-f-]{36})$/.exec(b.web_push_topic) : null;
    if (!m || !UUID.test(m[2])) errs.push("web_push_topic is not assigned:<uuid> or done:<uuid>");
    else if (urlId && m[2] !== urlId) errs.push("web_push_topic and url name different jobs");
    if (typeof b.web_push_topic === "string" && b.web_push_topic.length > 64) errs.push("web_push_topic is over 64 characters");
  }
  if ("ttl" in b && !(Number.isInteger(b.ttl) && b.ttl >= 1 && b.ttl <= 86400)) errs.push("ttl must be an integer from 1 to 86400");
  if ("idempotency_key" in b && !(typeof b.idempotency_key === "string" && UUID_9562.test(b.idempotency_key))) errs.push("idempotency_key is not an RFC 9562 UUID");
  // The kind in the topic must agree with the words: "gave you" is assigned, "finished" is done (Wren section 9).
  if (typeof b.web_push_topic === "string" && isObj(b.headings) && typeof b.headings.en === "string") {
    const kind = b.web_push_topic.split(":")[0];
    if (kind === "assigned" && !/ gave you a job$/.test(b.headings.en)) errs.push("assigned alert without the 'gave you a job' heading");
    if (kind === "done" && !/ finished a job$/.test(b.headings.en)) errs.push("done alert without the 'finished a job' heading");
    if (kind === "done" && isObj(b.contents) && typeof b.contents.en === "string" && !/\. Review it\.$/.test(b.contents.en)) errs.push("done alert without the 'Review it.' body");
  }
  return errs;
}

export async function startOnesignalMock(opts = {}) {
  let requests, byKey, script, timers, seq;
  const reset = () => { requests = []; byKey = new Map(); script = null; timers = new Set(); seq = 0; };
  reset();

  const server = await listen(async (req, res) => {
    const url = new URL(req.url, "http://mock");
    const p = url.pathname;

    // ---- control ----
    if (p === "/__mock/reset" && req.method === "POST") { for (const t of timers) clearTimeout(t); reset(); return sendJson(res, 200, { ok: true }); }
    if (p === "/__mock/requests" && req.method === "GET") return sendJson(res, 200, requests);
    if (p === "/__mock/deliveries" && req.method === "GET") return sendJson(res, 200, [...byKey.entries()].map(([key, v]) => ({ key, id: v.id, body: v.body, count: v.count })));
    if (p === "/__mock/script" && req.method === "POST") {
      const raw = await readBody(req);
      const b = raw.length ? JSON.parse(raw.toString("utf8")) : {};
      script = b.mode ? { mode: String(b.mode), times: Number.isInteger(b.times) ? b.times : undefined, delayMs: Number.isInteger(b.delayMs) ? b.delayMs : 6000 } : null;
      return sendJson(res, 200, { ok: true, script });
    }

    // ---- Create message ----
    if (p === "/notifications") {
      const auth = String(req.headers.authorization ?? "");
      const kind = /^Key\s+\S+/.test(auth) ? "Key" : /^Basic\s+\S+/i.test(auth) ? "Basic" : /^Bearer\s+\S+/i.test(auth) ? "Bearer" : "none";
      const rec = { seq: ++seq, at: new Date().toISOString(), method: req.method, path: p, query: Object.fromEntries(url.searchParams), authKind: kind, keyPresent: kind !== "none", valid: false, errors: [], body: null, deduped: false, scripted: null, status: 0, id: null };
      requests.push(rec);
      const answer = (status, body) => { rec.status = status; return sendJson(res, status, body); };
      if (req.method !== "POST") return answer(405, { errors: ["Use POST."] });
      if (kind !== "Key") return answer(401, { errors: ["Authorization must be 'Key <App API key>' (the mock accepts nothing else)."] });
      if (url.searchParams.get("c") !== "push") { rec.errors.push("query c=push is required"); return answer(400, { errors: rec.errors }); }
      let body = null, parsed = false;
      try {
        const buf = await readBody(req, MAX_BODY_BYTES);
        if (!/^application\/json/i.test(String(req.headers["content-type"] ?? ""))) rec.errors.push("Content-Type must be application/json");
        body = JSON.parse(buf.toString("utf8")); parsed = true;
      } catch (e) { rec.errors.push(e.status === 413 ? "body too large" : "body is not valid JSON"); }
      rec.body = body;
      if (parsed) rec.errors.push(...validateBody(body));
      if (rec.errors.length) return answer(400, { errors: rec.errors });
      rec.valid = true;

      // Idempotency (OneSignal: the same key inside 30 days sends once and returns the same id).
      const first = !byKey.has(body.idempotency_key);
      if (first) byKey.set(body.idempotency_key, { id: crypto.randomUUID(), body, count: 1 });
      else byKey.get(body.idempotency_key).count += 1;
      const { id } = byKey.get(body.idempotency_key);
      rec.deduped = !first; rec.id = id;

      if (script && (script.times === undefined || script.times > 0)) {
        if (script.times !== undefined) script.times -= 1;
        const mode = script.mode; rec.scripted = mode;
        switch (mode) {
          case "no_subscribers": rec.id = null; if (first) byKey.delete(body.idempotency_key); return answer(200, { id: "", errors: ["All included players are not subscribed"] });
          case "invalid_aliases": return answer(200, { id, external_id: body.idempotency_key, errors: { invalid_aliases: { external_id: [body.include_aliases.external_id[0]] } } });
          case "400": case "401": case "403": case "429": case "500": if (first) byKey.delete(body.idempotency_key); rec.id = null; return answer(Number(mode), { errors: [`scripted ${mode}`] });
          case "badjson": res.writeHead(200, { "content-type": "application/json" }); rec.status = 200; return res.end("{not json");
          case "delay":
            await new Promise((resolve) => { const t = setTimeout(() => { timers.delete(t); resolve(); }, script?.delayMs ?? 6000); timers.add(t); });
            if (res.writableEnded || res.destroyed) return undefined;
            return answer(200, { id, external_id: body.idempotency_key });
          default: break;
        }
      } else if (script && script.times <= 0) script = null;
      return answer(200, { id, external_id: body.idempotency_key });
    }
    return sendJson(res, 404, { errors: ["Not found (mock)."] });
  }, opts.port ?? 0);

  return {
    url: server.url, port: server.port,
    requests: () => requests,
    deliveries: () => [...byKey.entries()].map(([key, v]) => ({ key, id: v.id, body: v.body, count: v.count })),
    reset: () => { for (const t of timers) clearTimeout(t); reset(); },
    setScript: (s) => { script = s ? { delayMs: 6000, ...s } : null; },
    close: async () => { for (const t of timers) clearTimeout(t); await server.close(); },
  };
}
