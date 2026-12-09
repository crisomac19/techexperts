// Supabase mock: GoTrue (auth) + the slice of PostgREST that Hearthlist uses. Test use only.
//
// Faithful where it matters for our guards: ES256 tokens with a JWKS, `amr` entries, `aal`, `session_id`,
// dead sessions, RFC 6238 TOTP, PKCE (S256). Approximations are listed in tests/mocks/README.md.
// Binds 127.0.0.1 only. No real keys: the mock accepts only `sb_publishable_` apikeys and
// answers 401 to anything that looks like a secret or service_role key.

import crypto from "node:crypto";
import "./lib/tripwire.mjs";
import { listen, readJson, readBody, sendJson, bearer } from "./lib/http.mjs";
import { createPostgrest } from "./postgrest-pglite.mjs";
import { createStorage } from "./storage-pglite.mjs";
import { makeKeyPair, sign, verify } from "./lib/jwt.mjs";
import { verifyTotp } from "./lib/totp.mjs";

// RFC 6238 appendix B secret (ASCII "12345678901234567890"): fixed on purpose, public, worthless.
export const TEST_TOTP_SECRET = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";

export const SEED_IDS = Object.freeze({
  user: "00000000-0000-4000-8000-0000000000a1",
  admin: "00000000-0000-4000-8000-0000000000a2",
  oauthAdmin: "00000000-0000-4000-8000-0000000000a3",
  noProfile: "00000000-0000-4000-8000-0000000000a4",
});
const FACTOR_IDS = Object.freeze({
  admin: "00000000-0000-4000-8000-0000000000f2",
  oauthAdmin: "00000000-0000-4000-8000-0000000000f3",
});

const uuid = () => crypto.randomUUID();

/** Does an uploaded image still carry metadata? JPEG: APP1 Exif/XMP, APP13 or a GPS tag; WebP: EXIF/XMP chunks. */
export function inspectImage(b) {
  const out = { format: "unknown", hasExif: false, hasXmp: false, hasGps: false, width: 0, height: 0 };
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    out.format = "jpeg";
    let i = 2;
    while (i + 4 < b.length && b[i] === 0xff) {
      const marker = b[i + 1]; const len = b.readUInt16BE(i + 2);
      if (marker === 0xe1 && b.subarray(i + 4, i + 8).toString("latin1") === "Exif") out.hasExif = true;
      if (marker === 0xe1 && b.subarray(i + 4, i + 33).toString("latin1").startsWith("http://ns.adobe.com/xap")) out.hasXmp = true;
      if ((marker >= 0xc0 && marker <= 0xcf) && ![0xc4, 0xc8, 0xcc].includes(marker)) { out.height = b.readUInt16BE(i + 5); out.width = b.readUInt16BE(i + 7); }
      if (marker === 0xda) break;
      i += 2 + len;
    }
  } else if (b.length > 12 && b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP") {
    out.format = "webp";
    let i = 12;
    while (i + 8 <= b.length) {
      const id = b.subarray(i, i + 4).toString("latin1"); const len = b.readUInt32LE(i + 4);
      if (id === "EXIF") out.hasExif = true;
      if (id === "XMP ") out.hasXmp = true;
      if (id === "VP8X") { out.width = 1 + b.readUIntLE(i + 12, 3); out.height = 1 + b.readUIntLE(i + 15, 3); }
      else if (id === "VP8 " && !out.width) { out.width = b.readUInt16LE(i + 14) & 0x3fff; out.height = b.readUInt16LE(i + 16) & 0x3fff; }
      else if (id === "VP8L" && !out.width) { const v = b.readUInt32LE(i + 9); out.width = 1 + (v & 0x3fff); out.height = 1 + ((v >> 14) & 0x3fff); }
      i += 8 + len + (len % 2);
    }
  }
  out.hasGps = /GPS\0|GPSLatitude|GPSLongitude/.test(b.toString("latin1"));
  return out;
}
const sha256hex = (s) => crypto.createHash("sha256").update(s).digest("hex");
const nowSec = () => Math.floor(Date.now() / 1000);
const iso = (sec = nowSec()) => new Date(sec * 1000).toISOString();

function hashPassword(pw, salt) {
  return crypto.scryptSync(pw, salt, 32);
}

/**
 * @param {object} [opts]
 * @param {number} [opts.port] 0 = ephemeral
 * @param {string} [opts.password] seeded users' password; default is random per start
 * @param {number} [opts.accessTokenTtl] seconds, default 3600
 * @param {string} [opts.siteUrl] fallback redirect, default http://localhost:8888
 * @param {string[]} [opts.redirectAllowList] exact redirect_to values (production-style, no wildcards)
 * @param {boolean} [opts.strictAalOnPasswordChange] default true (see README, approximation)
 * @param {object} [opts.db] a tests/db/harness.mjs database. With it, /rest/v1 and /storage/v1 run on REAL Postgres (RLS, RPCs,
 *   storage policies) and users, sessions and factors are mirrored into auth.* so the migrations' triggers and RPCs see them.
 *   Without it the v1 in-memory approximation is used (profiles + two RPCs only).
 */
export async function startSupabaseMock(opts = {}) {
  const accessTokenTtl = opts.accessTokenTtl ?? 3600;
  const SITE = `http://localhost:${8888 + (Number.parseInt(process.env.QA_PORT_OFFSET ?? "0", 10) || 0)}`;
  const siteUrl = opts.siteUrl ?? SITE;
  const strictAal = opts.strictAalOnPasswordChange ?? true;
  const redirectAllowList = new Set(
    opts.redirectAllowList ?? [
      `${SITE}/app/auth/callback/`,
      `${SITE}/app/reset/`,
      `${SITE}/reset/`,
    ],
  );
  const password = opts.password ?? process.env.MOCK_SEED_PASSWORD ?? `hl-${crypto.randomBytes(12).toString("base64url")}`;
  if (password.length < 12) throw new Error("mock password must be at least 12 characters");

  const key = makeKeyPair();
  const foreignKey = makeKeyPair("mock-foreign"); // for "signed by someone else" tokens
  const salt = crypto.randomBytes(16);

  const db = opts.db ?? null;
  const pgrest = db ? createPostgrest(db) : null;
  const storageKey = makeKeyPair("mock-storage");
  const storage = db ? createStorage(db, {
    signToken: (payload) => sign({ ...payload, iss: "storage-mock" }, storageKey),
    verifyToken: (t) => verify(t, [storageKey]),
  }) : null;
  let dbStale = true;
  let dbSig = "";
  const dbUsers = new Set();
  let dbChain = Promise.resolve();

  /** Mirror users, sessions and factors into auth.* (lazy, before a database-backed request). */
  function syncDb() {
    if (!db) return Promise.resolve();
    dbChain = dbChain.then(async () => {
      if (dbStale) { await db.reset(); pgrest.invalidate(); storage.reset(); dbUsers.clear(); dbSig = ""; dbStale = false; }
      for (const u of users.values()) {
        if (dbUsers.has(u.id)) continue;
        await db.adminQuery("insert into auth.users (id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, is_anonymous) values ($1, 'authenticated', 'authenticated', $2, $3, $4::jsonb, $5::jsonb, $6)",
          [u.id, u.email || null, u.email_confirmed_at, JSON.stringify({ provider: u.googleIdentity ? "google" : "email" }), JSON.stringify(u.user_metadata ?? {}), !!u.is_anonymous]);
        dbUsers.add(u.id);
        const p = profiles.get(u.id); // seed intent only; the signup trigger made the real row
        if (!p) await db.adminQuery("delete from public.profiles where id = $1", [u.id]);
        else if (p.role !== "user") await db.adminQuery("update public.profiles set role = $2 where id = $1", [u.id, p.role]);
      }
      const sig = JSON.stringify([[...sessions.values()].map((x) => [x.id, x.alive, x.not_after]), [...factors.values()].map((f) => [f.id, f.status])]);
      if (sig !== dbSig) {
        dbSig = sig;
        await db.adminQuery("delete from auth.sessions");
        for (const x of sessions.values()) if (x.alive && dbUsers.has(x.user_id)) await db.adminQuery("insert into auth.sessions (id, user_id, not_after, aal) values ($1, $2, $3, $4)", [x.id, x.user_id, x.not_after ? iso(x.not_after) : null, x.aal]);
        await db.adminQuery("delete from auth.mfa_factors");
        for (const f of factors.values()) if (dbUsers.has(f.user_id)) await db.adminQuery("insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, secret, created_at, updated_at) values ($1, $2, $3, $4, $5, $6, $7, $8)", [f.id, f.user_id, f.friendly_name, f.factor_type, f.status, f.secret, f.created_at, f.updated_at]);
      }
    });
    return dbChain;
  }
  const restOut = (res, r) => {
    if (r.body === undefined) { res.writeHead(r.status, r.headers ?? {}); return res.end(); }
    return sendJson(res, r.status, r.body, r.headers ?? {});
  };

  let users, profiles, factors, sessions, refreshTokens, authCodes, challenges, emails, requestLog;
  let server;
  const issuer = () => `${server.url}/auth/v1`;

  function seed() {
    users = new Map();
    profiles = new Map();
    factors = new Map();
    sessions = new Map();
    refreshTokens = new Map();
    authCodes = new Map();
    challenges = new Map();
    emails = [];
    requestLog = [];
    dbStale = true;
    const t = nowSec() - 86400;
    const add = (id, email, { pw, role, googleIdentity, profile = true }) => {
      users.set(id, {
        id, email, email_confirmed_at: iso(t), created_at: iso(t), updated_at: iso(t),
        pwHash: pw ? hashPassword(password, salt) : null,
        googleIdentity: !!googleIdentity, is_anonymous: false, user_metadata: {}, banned: false,
      });
      if (profile) profiles.set(id, { id, role, created_at: iso(t) });
    };
    add(SEED_IDS.user, "user@hearthlist.test", { pw: true, role: "user" });
    add(SEED_IDS.admin, "admin@hearthlist.test", { pw: true, role: "super_admin" });
    add(SEED_IDS.oauthAdmin, "oauth-admin@hearthlist.test", { pw: false, role: "super_admin", googleIdentity: true });
    add(SEED_IDS.noProfile, "no-profile@hearthlist.test", { pw: true, role: "user", profile: false });
    for (const [uid, fid] of [[SEED_IDS.admin, FACTOR_IDS.admin], [SEED_IDS.oauthAdmin, FACTOR_IDS.oauthAdmin]]) {
      factors.set(fid, {
        id: fid, user_id: uid, factor_type: "totp", status: "verified", friendly_name: "Test authenticator",
        secret: TEST_TOTP_SECRET, created_at: iso(t), updated_at: iso(t),
      });
    }
  }
  seed();

  // ---------- sessions and tokens ----------
  function newSession(user, method, extra = {}) {
    const id = uuid();
    const ts = nowSec();
    const s = {
      id, user_id: user.id, aal: "aal1", amr: [{ method, timestamp: ts }], created_at: ts, alive: true, not_after: null, // not_after: null is the Free-plan default (no session time-box)
      provider: extra.provider ?? "email", ...extra.session,
    };
    sessions.set(id, s);
    return s;
  }

  function accessToken(user, s, o = {}) {
    const iat = o.iat ?? nowSec();
    const payload = {
      iss: o.iss ?? issuer(),
      aud: o.aud ?? "authenticated",
      sub: user.id,
      iat,
      exp: o.exp ?? iat + (o.expires_in ?? accessTokenTtl),
      email: user.email ?? "",
      phone: "",
      app_metadata: { provider: s.provider, providers: [s.provider] },
      user_metadata: user.user_metadata ?? {},
      role: o.role ?? "authenticated",
      aal: o.aal ?? s.aal,
      amr: o.amr ?? s.amr,
      session_id: o.session_id ?? s.id,
      is_anonymous: o.is_anonymous ?? !!user.is_anonymous,
    };
    return sign(payload, o.foreign ? foreignKey : key);
  }

  function issueRefresh(s) {
    const token = crypto.randomBytes(9).toString("base64url");
    refreshTokens.set(token, { session_id: s.id, used: false });
    s.currentRefresh = token;
    return token;
  }

  function userJson(u) {
    const fl = [...factors.values()].filter((f) => f.user_id === u.id).map((f) => ({
      id: f.id, friendly_name: f.friendly_name, factor_type: f.factor_type, status: f.status,
      created_at: f.created_at, updated_at: f.updated_at,
    }));
    const identities = [];
    if (u.pwHash) identities.push({ identity_id: uuid(), id: u.id, user_id: u.id, provider: "email", identity_data: { email: u.email } });
    if (u.googleIdentity) identities.push({ identity_id: uuid(), id: u.id, user_id: u.id, provider: "google", identity_data: { email: u.email } });
    return {
      id: u.id, aud: "authenticated", role: "authenticated", email: u.email,
      email_confirmed_at: u.email_confirmed_at, phone: "",
      app_metadata: { provider: u.googleIdentity ? "google" : "email", providers: identities.map((i) => i.provider) },
      user_metadata: u.user_metadata ?? {}, identities, factors: fl,
      created_at: u.created_at, updated_at: u.updated_at, is_anonymous: !!u.is_anonymous,
    };
  }

  // Identical shape for a new and a known address (T-ENUM-1).
  function signupJson(u, fresh = false) {
    return { id: u.id, aud: "authenticated", role: "authenticated", email: u.email, phone: "", confirmation_sent_at: iso(), app_metadata: { provider: "email", providers: ["email"] }, user_metadata: u.user_metadata ?? {}, identities: fresh ? [{ identity_id: uuid(), id: u.id, user_id: u.id, provider: "email", identity_data: { email: u.email } }] : [], created_at: u.created_at, updated_at: u.updated_at, is_anonymous: false };
  }

  function sessionResponse(user, s, o = {}) {
    const at = accessToken(user, s, o);
    return {
      access_token: at, token_type: "bearer", expires_in: accessTokenTtl,
      expires_at: nowSec() + accessTokenTtl, refresh_token: issueRefresh(s), user: userJson(user),
    };
  }

  const authErr = (res, status, error_code, msg) => sendJson(res, status, { code: status, error_code, msg });

  /** Verify the bearer: signature, expiry, iss, aud. Returns {claims} or sends the error and returns null. */
  function claimsOr(req, res, { requireSession = true, style = "auth" } = {}) {
    const tok = bearer(req);
    const err = (status, code, msg) =>
      style === "rest" ? sendJson(res, status, { code, message: msg, details: null, hint: null }) : authErr(res, status, code === "PGRST301" ? "bad_jwt" : code, msg);
    if (!tok) return err(401, style === "rest" ? "PGRST302" : "no_authorization", "Anonymous access is disabled or missing authorization header"), null;
    let claims;
    try {
      claims = verify(tok, [key]);
    } catch (e) {
      if (e.code === "expired") return err(401, style === "rest" ? "PGRST303" : "bad_jwt", "JWT expired"), null;
      return err(401, style === "rest" ? "PGRST301" : "bad_jwt", `invalid JWT: ${e.code}`), null;
    }
    if (claims.iss !== issuer() || claims.aud !== "authenticated") return err(401, style === "rest" ? "PGRST301" : "bad_jwt", "invalid claim: iss or aud"), null;
    if (requireSession) {
      const s = sessions.get(claims.session_id);
      if (!s || !s.alive || (s.not_after && s.not_after <= nowSec())) return authErr(res, 403, "session_not_found", "Session from session_id claim in JWT does not exist"), null;
    }
    return { claims, tok };
  }

  // ---------- apikey rules ----------
  function apikeyOk(req, res, style) {
    const k = String(req.headers.apikey || "");
    requestLog[requestLog.length - 1].apikeyKind = !k ? "none" : k.startsWith("sb_publishable_") ? "publishable" : new RegExp("^sb_se" + "cret_|service_role").test(k) || k.split(".").length === 3 ? "secret_or_jwt" : "other";
    const kind = requestLog[requestLog.length - 1].apikeyKind;
    if (kind === "publishable") return true;
    const msg = kind === "none" ? "No API key found in request" : "Forbidden use of secret API key in browser or function code (mock only accepts sb_publishable_ keys)";
    if (style === "rest") sendJson(res, 401, { message: msg, hint: "Mock accepts only sb_publishable_ apikeys" });
    else sendJson(res, 401, { code: 401, error_code: "no_api_key", msg });
    return false;
  }

  // ---------- handlers ----------
  const strong = (pw) => typeof pw === "string" && pw.length >= 12;
  const findByEmail = (email) => (email ? [...users.values()].find((u) => u.email === String(email).toLowerCase()) : undefined);

  function matchPassword(u, pw) {
    if (!u?.pwHash || typeof pw !== "string") return false;
    return crypto.timingSafeEqual(hashPassword(pw, salt), u.pwHash);
  }

  function pkceOk(challenge, verifier) {
    return typeof verifier === "string" && crypto.createHash("sha256").update(verifier).digest("base64url") === challenge;
  }

  function queueEmail(to, type, redirect_to) {
    const token_hash = crypto.randomBytes(16).toString("hex");
    const otp = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
    const rec = { to, type, token_hash, token: otp, redirect_to: redirect_to ?? null, created_at: iso(), used: false };
    emails.push(rec);
    return rec;
  }

  async function auth(req, res, url, path) {
    const method = req.method;
    if (path === "/.well-known/jwks.json" && method === "GET") {
      return sendJson(res, 200, { keys: [key.jwk] }, { "cache-control": "public, max-age=600" });
    }
    if (path === "/health" && method === "GET") return sendJson(res, 200, { name: "GoTrue (mock)", version: "mock" });

    // GET /authorize: the "Google" redirect. No real Google involved.
    if (path === "/authorize" && method === "GET") {
      const provider = url.searchParams.get("provider");
      if (provider !== "google") return authErr(res, 400, "validation_failed", "Unsupported provider (mock supports google)");
      let redirect = url.searchParams.get("redirect_to") || "";
      if (!redirectAllowList.has(redirect)) redirect = siteUrl; // like GoTrue: falls back to the Site URL
      const dest = new URL(redirect);
      if (url.searchParams.get("mock_google") === "deny") {
        dest.searchParams.set("error", "access_denied");
        dest.searchParams.set("error_description", "User denied access");
        res.writeHead(302, { location: dest.toString() });
        return res.end();
      }
      const challenge = url.searchParams.get("code_challenge");
      if (!challenge || url.searchParams.get("code_challenge_method")?.toLowerCase() !== "s256") {
        return authErr(res, 400, "validation_failed", "PKCE required: code_challenge with method s256 (implicit flow is not allowed)");
      }
      const hint = String(url.searchParams.get("login_hint") || "user@hearthlist.test").toLowerCase();
      let u = findByEmail(hint);
      if (!u) {
        // Google sign-in for a new address: Supabase creates a confirmed user with a google identity and the signup trigger adds the profile (role user).
        if (!/^[^@\s]+@[^@\s]+$/.test(hint)) return authErr(res, 400, "validation_failed", "mock: login_hint is not an email");
        const id = uuid();
        u = { id, email: hint, email_confirmed_at: iso(), created_at: iso(), updated_at: iso(), pwHash: null, googleIdentity: true, is_anonymous: false, user_metadata: {} };
        users.set(id, u);
        profiles.set(id, { id, role: "user", created_at: iso() });
      }
      const code = crypto.randomBytes(12).toString("base64url");
      authCodes.set(code, { user_id: u.id, challenge, method: "oauth", expires: nowSec() + 300 });
      dest.searchParams.set("code", code);
      res.writeHead(302, { location: dest.toString() });
      return res.end();
    }

    if (!apikeyOk(req, res, "auth")) return;

    if (path === "/token" && method === "POST") {
      const grant = url.searchParams.get("grant_type");
      const body = await readJson(req);
      if (grant === "password") {
        const u = findByEmail(body.email);
        if (!u || !matchPassword(u, body.password)) return authErr(res, 400, "invalid_credentials", "Invalid login credentials");
        if (!u.email_confirmed_at) return authErr(res, 400, "email_not_confirmed", "Email not confirmed");
        const s = newSession(u, "password");
        return sendJson(res, 200, sessionResponse(u, s));
      }
      if (grant === "pkce") {
        const rec = authCodes.get(body.auth_code);
        authCodes.delete(body.auth_code); // one use
        if (!rec || rec.expires < nowSec()) return authErr(res, 404, "flow_state_not_found", "invalid flow state, no valid flow state found");
        if (!pkceOk(rec.challenge, body.code_verifier)) return authErr(res, 400, "bad_code_verifier", "code challenge does not match previously saved code verifier");
        const u = users.get(rec.user_id);
        const s = newSession(u, rec.method, { provider: rec.method === "oauth" ? "google" : "email" });
        return sendJson(res, 200, sessionResponse(u, s));
      }
      if (grant === "refresh_token") {
        const rt = refreshTokens.get(body.refresh_token);
        const s = rt && sessions.get(rt.session_id);
        if (!rt || !s || !s.alive) return authErr(res, 400, "refresh_token_not_found", "Invalid Refresh Token: Refresh Token Not Found");
        if (rt.used) return authErr(res, 400, "refresh_token_already_used", "Invalid Refresh Token: Already Used");
        rt.used = true;
        return sendJson(res, 200, sessionResponse(users.get(s.user_id), s));
      }
      return authErr(res, 400, "validation_failed", "unsupported grant_type");
    }

    if (path === "/signup" && method === "POST") {
      const body = await readJson(req);
      if (!body.email && !body.password) {
        // anonymous sign-in
        const id = uuid();
        const u = { id, email: "", email_confirmed_at: null, created_at: iso(), updated_at: iso(), pwHash: null, is_anonymous: true, user_metadata: body.data ?? {} };
        users.set(id, u);
        profiles.set(id, { id, role: "user", created_at: iso() });
        const s = newSession(u, "anonymous", { provider: "anonymous" });
        return sendJson(res, 200, sessionResponse(u, s));
      }
      if (!strong(body.password)) return authErr(res, 422, "weak_password", "Password should be at least 12 characters.");
      const email = String(body.email || "").toLowerCase();
      if (!/^[^@\s]+@[^@\s]+$/.test(email)) return authErr(res, 422, "validation_failed", "Unable to validate email address: invalid format");
      const existing = findByEmail(email);
      if (existing) {
        // Anti-enumeration (D10): same shape and status as a fresh sign-up; no email is sent.
        return sendJson(res, 200, signupJson({ id: uuid(), email, created_at: iso(), updated_at: iso(), user_metadata: {} }));
      }
      const id = uuid();
      // user_metadata is whatever the client sent (it is attacker-controlled); it never becomes the role.
      const u = { id, email, email_confirmed_at: null, created_at: iso(), updated_at: iso(), pwHash: hashPassword(body.password, salt), is_anonymous: false, user_metadata: body.data ?? {} };
      users.set(id, u);
      profiles.set(id, { id, role: "user", created_at: iso() }); // the signup trigger inserts only id (role default)
      queueEmail(email, "signup", body.redirect_to ?? url.searchParams.get("redirect_to"));
      return sendJson(res, 200, signupJson(u, true)); // a new address carries its one email identity; a repeat sign-up keeps identities: [] (Supabase's own anti-enumeration shape)
    }

    if (path === "/resend" && method === "POST") {
      const body = await readJson(req);
      const u = findByEmail(body.email);
      // Same answer for every address (T-ENUM-1); only an unconfirmed password account is mailed.
      if (body.type === "signup" && u && !u.email_confirmed_at && u.pwHash) queueEmail(u.email, "signup", body.redirect_to ?? url.searchParams.get("redirect_to") ?? body.options?.emailRedirectTo);
      return sendJson(res, 200, {});
    }

    if (path === "/recover" && method === "POST") {
      const body = await readJson(req);
      const u = findByEmail(body.email);
      if (u) queueEmail(u.email, "recovery", url.searchParams.get("redirect_to") ?? body.redirect_to);
      return sendJson(res, 200, {}); // same answer for known and unknown emails (T-ENUM-1)
    }

    if (path === "/verify" && method === "POST") {
      const body = await readJson(req);
      const typeOk = (t) => t === body.type || (body.type === "email" && t === "signup"); // type "email" also confirms a sign-up
      const rec = emails.find((e) => !e.used && typeOk(e.type) && (body.token_hash ? e.token_hash === body.token_hash : e.token === body.token && e.to === String(body.email || "").toLowerCase()));
      if (!rec) return authErr(res, 403, "otp_expired", "Email link is invalid or has expired");
      rec.used = true;
      const u = findByEmail(rec.to);
      if (rec.type === "signup") u.email_confirmed_at = iso();
      const s = newSession(u, "otp");
      return sendJson(res, 200, sessionResponse(u, s));
    }

    if (path === "/logout" && method === "POST") {
      const c = claimsOr(req, res, { requireSession: false });
      if (!c) return;
      const scope = url.searchParams.get("scope") || "global";
      for (const x of sessions.values()) {
        if (x.user_id !== c.claims.sub) continue;
        if (scope === "global") x.alive = false;
        else if (scope === "others") { if (x.id !== c.claims.session_id) x.alive = false; }
        else if (x.id === c.claims.session_id) x.alive = false; // local
      }
      res.writeHead(204);
      return res.end();
    }

    if (path === "/user" && method === "GET") {
      const c = claimsOr(req, res);
      if (!c) return;
      return sendJson(res, 200, userJson(users.get(c.claims.sub)));
    }

    if (path === "/user" && method === "PUT") {
      const c = claimsOr(req, res);
      if (!c) return;
      const u = users.get(c.claims.sub);
      const s = sessions.get(c.claims.session_id);
      const body = await readJson(req);
      if (body.password !== undefined) {
        const hasVerified = [...factors.values()].some((f) => f.user_id === u.id && f.status === "verified");
        if (strictAal && hasVerified && s.aal !== "aal2") return authErr(res, 401, "insufficient_aal", "AAL2 required to update password when MFA is enrolled");
        if (!strong(body.password)) return authErr(res, 422, "weak_password", "Password should be at least 12 characters.");
        u.pwHash = hashPassword(body.password, salt);
      }
      if (body.data) u.user_metadata = { ...u.user_metadata, ...body.data };
      u.updated_at = iso();
      return sendJson(res, 200, userJson(u));
    }

    // ----- MFA -----
    if (path === "/factors" && method === "POST") {
      const c = claimsOr(req, res);
      if (!c) return;
      const body = await readJson(req);
      if (body.factor_type !== "totp") return authErr(res, 422, "validation_failed", "mock supports totp only");
      const id = uuid();
      const t = iso();
      factors.set(id, { id, user_id: c.claims.sub, factor_type: "totp", status: "unverified", friendly_name: body.friendly_name ?? "", secret: TEST_TOTP_SECRET, created_at: t, updated_at: t });
      const uri = `otpauth://totp/${encodeURIComponent(body.issuer ?? "Hearthlist")}:${encodeURIComponent(users.get(c.claims.sub).email)}?secret=${TEST_TOTP_SECRET}&issuer=${encodeURIComponent(body.issuer ?? "Hearthlist")}`;
      return sendJson(res, 200, { id, type: "totp", friendly_name: body.friendly_name ?? "", totp: { qr_code: '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>', secret: TEST_TOTP_SECRET, uri } });
    }

    let m = /^\/factors\/([0-9a-f-]{36})(\/challenge|\/verify)?$/.exec(path);
    if (m) {
      const c = claimsOr(req, res);
      if (!c) return;
      const f = factors.get(m[1]);
      if (!f || f.user_id !== c.claims.sub) return authErr(res, 404, "mfa_factor_not_found", "MFA factor not found");
      if (m[2] === "/challenge" && method === "POST") {
        const id = uuid();
        const expires = nowSec() + 300;
        challenges.set(id, { id, factor_id: f.id, expires, used: false });
        return sendJson(res, 200, { id, type: "totp", expires_at: expires });
      }
      if (m[2] === "/verify" && method === "POST") {
        const body = await readJson(req);
        const ch = challenges.get(body.challenge_id);
        if (!ch || ch.factor_id !== f.id) return authErr(res, 404, "mfa_factor_not_found", "MFA challenge not found");
        if (ch.used || ch.expires < nowSec()) return authErr(res, 422, "mfa_challenge_expired", "MFA challenge has expired, verify against another challenge or create a new challenge.");
        if (!verifyTotp(f.secret, body.code)) return authErr(res, 400, "mfa_verification_failed", "Invalid TOTP code entered");
        ch.used = true;
        f.status = "verified";
        f.updated_at = iso();
        const s = sessions.get(c.claims.session_id);
        s.aal = "aal2";
        s.amr = [{ method: "totp", timestamp: nowSec() }, ...s.amr];
        return sendJson(res, 200, sessionResponse(users.get(c.claims.sub), s));
      }
      if (!m[2] && method === "DELETE") {
        const s = sessions.get(c.claims.session_id);
        if (f.status === "verified" && s.aal !== "aal2") return authErr(res, 401, "insufficient_aal", "AAL2 required to unenroll a verified factor");
        factors.delete(f.id);
        return sendJson(res, 200, { id: f.id });
      }
    }

    return authErr(res, 404, "not_found", `mock: no route ${method} /auth/v1${path}`);
  }

  // ---------- PostgREST slice ----------
  const profileCols = ["id", "role", "created_at"];
  const restErr = (res, status, code, message) => sendJson(res, status, { code, message, details: null, hint: null });

  async function rest(req, res, url, path) {
    if (!apikeyOk(req, res, "rest")) return;
    const tok = bearer(req);
    // The publishable key used as bearer (or nothing) is the `anon` role.
    const isAnon = !tok || tok.startsWith("sb_publishable_");
    let claims = null;
    if (!isAnon) {
      const c = claimsOr(req, res, { requireSession: false, style: "rest" }); // PostgREST does not know about sessions
      if (!c) return;
      claims = c.claims;
      if (claims.role !== "authenticated") return restErr(res, 401, "42501", "permission denied");
    }

    if (pgrest) { // database-backed: the real policies and functions decide
      await syncDb();
      let bodyJson = null;
      if (req.method === "POST" || req.method === "PATCH" || req.method === "PUT") { try { bodyJson = await readJson(req); } catch (e) { return restErr(res, 400, "PGRST102", "Empty or invalid json"); } }
      const r = await pgrest.handle(req, url, path, { claims, isAnon }, bodyJson);
      return restOut(res, r);
    }

    if (path === "/profiles") {
      if (isAnon) return restErr(res, 401, "42501", "permission denied for table profiles");
      if (req.method !== "GET" && req.method !== "HEAD") return restErr(res, 403, "42501", `permission denied for table profiles (no ${req.method} grant, role is locked)`);
      let rows = [profiles.get(claims.sub)].filter(Boolean); // RLS: own row only, keyed on the bearer's sub
      for (const [col, val] of url.searchParams) {
        if (["select", "limit", "offset", "order"].includes(col)) continue;
        // PostgREST: an unknown filter column is 42703; an operator is required (eq here). Only eq is implemented: anything else is refused, not ignored.
        if (!profileCols.includes(col)) return restErr(res, 400, "42703", `column profiles.${col} does not exist`);
        const f = /^eq\.(.*)$/.exec(val);
        if (!f) return restErr(res, 400, "PGRST100", `mock: only the eq operator is implemented (got "${val}")`);
        rows = rows.filter((r) => String(r[col]) === f[1]);
      }
      const sel = url.searchParams.get("select");
      if (sel && sel !== "*") {
        const cols = sel.split(",").map((s) => s.trim());
        if (cols.some((c) => !profileCols.includes(c))) return restErr(res, 400, "42703", "column does not exist");
        rows = rows.map((r) => Object.fromEntries(cols.map((c) => [c, r[c]])));
      }
      const limit = Number(url.searchParams.get("limit"));
      if (limit > 0) rows = rows.slice(0, limit);
      if (String(req.headers.accept || "").includes("application/vnd.pgrst.object+json")) {
        if (rows.length !== 1) return restErr(res, 406, "PGRST116", "JSON object requested, multiple (or no) rows returned");
        return sendJson(res, 200, rows[0]);
      }
      return sendJson(res, 200, rows);
    }

    const rpc = /^\/rpc\/([a-z_]+)$/.exec(path);
    if (rpc && req.method === "POST") {
      const body = await readJson(req);
      const hasArgs = body && typeof body === "object" && Object.keys(body).length > 0;
      if (rpc[1] !== "session_is_live" && rpc[1] !== "my_mfa_factors") return restErr(res, 404, "PGRST202", `Could not find the function public.${rpc[1]} in the schema cache`);
      if (hasArgs) return restErr(res, 404, "PGRST202", `Could not find the function public.${rpc[1]}(...) with those arguments`);
      if (isAnon) return restErr(res, 401, "42501", `permission denied for function ${rpc[1]}`);
      if (rpc[1] === "session_is_live") {
        const s = sessions.get(claims.session_id);
        return sendJson(res, 200, !!(s && s.alive && s.user_id === claims.sub && (!s.not_after || s.not_after > nowSec())));
      }
      const rows = [...factors.values()]
        .filter((f) => f.user_id === claims.sub)
        .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))
        .map((f) => ({ id: f.id, factor_type: f.factor_type, status: f.status, created_at: f.created_at, updated_at: f.updated_at }));
      return sendJson(res, 200, rows);
    }

    return restErr(res, 404, "PGRST205", `mock: no route ${req.method} /rest/v1${path}`);
  }

  async function storageRoute(req, res, url, rest) {
    const signedGet = /^\/object\/sign\//.test(rest) && req.method === "GET"; // the signed token is the credential
    let who = { claims: null, isAnon: true };
    if (!signedGet) {
      if (!apikeyOk(req, res, "rest")) return;
      const tok = bearer(req);
      if (tok && !tok.startsWith("sb_publishable_")) {
        const c = claimsOr(req, res, { requireSession: false, style: "rest" });
        if (!c) return;
        who = { claims: c.claims, isAnon: false };
      }
    }
    await syncDb();
    const buf = req.method === "GET" || req.method === "HEAD" ? Buffer.alloc(0) : await readBody(req);
    const r = await storage.handle(req, url, rest, who, buf);
    if (r.bytes) { res.writeHead(r.status, { "content-type": r.mime, "content-length": r.bytes.length }); return res.end(r.bytes); }
    return sendJson(res, r.status, r.body);
  }

  // ---------- control endpoints (mock-only, 127.0.0.1) ----------
  async function control(req, res, url, path) {
    const body = req.method === "GET" || req.method === "DELETE" ? {} : await readJson(req);
    if (path === "/seed" && req.method === "GET") return sendJson(res, 200, seedInfo());
    if (path === "/reset" && req.method === "POST") { seed(); return sendJson(res, 200, { ok: true }); }
    if (path === "/requests" && req.method === "GET") return sendJson(res, 200, requestLog);
    if (path === "/storage/objects" && req.method === "GET" && storage) { // what the browser really uploaded (for the "no EXIF" check)
      return sendJson(res, 200, [...storage.blobs].map(([k, v]) => ({ key: k, mime: v.mime, size: v.bytes.length, ...inspectImage(v.bytes) })));
    }
    if (path === "/users" && req.method === "POST") { // a confirmed email+password user (the run's seed password), for specs that need a partner
      const email = String(body.email ?? "").toLowerCase();
      if (!email || [...users.values()].some((x) => x.email === email)) return sendJson(res, 409, { message: "email missing or already used" });
      const id = uuid(), t = nowSec();
      users.set(id, { id, email, email_confirmed_at: iso(t), created_at: iso(t), updated_at: iso(t), pwHash: hashPassword(password, salt), googleIdentity: false, is_anonymous: false, user_metadata: {}, banned: false });
      profiles.set(id, { id, role: "user", created_at: iso(t) });
      return sendJson(res, 200, { id, email });
    }
    if (path === "/sql" && req.method === "POST" && db) { // admin SQL for test setup only (e.g. dropping a function to simulate "not deployed"); 127.0.0.1 only
      await syncDb();
      if (body.migrations) await db.applyMigrations({ only: (f) => f >= "20261209" }); // the v2 migrations are re-runnable; put back anything a test dropped (the migrations are re-runnable)
      let rows = [];
      if (body.sql) { const r = await db.pg.exec(String(body.sql)); rows = r.at(-1)?.rows ?? []; }
      pgrest.invalidate();
      return sendJson(res, 200, { rows });
    }
    if (path === "/emails" && req.method === "GET") {
      const to = url.searchParams.get("to");
      return sendJson(res, 200, emails.filter((e) => !to || e.to === to.toLowerCase()));
    }
    if (path === "/mint" && req.method === "POST") {
      // Craft a token for negative tests. Defaults to a live aal1 password session for body.user.
      const u = users.get(SEED_IDS[body.user] ?? body.user);
      if (!u) return sendJson(res, 404, { message: "unknown user (use admin, user, oauthAdmin, noProfile or an id)" });
      const method = body.method ?? "password";
      const s = newSession(u, method, { provider: method === "oauth" ? "google" : "email" });
      if (body.aal) s.aal = body.aal;
      if (body.amr) s.amr = body.amr;
      if (body.session === "dead") s.alive = false;
      const access_token = accessToken(u, s, {
        iss: body.iss, aud: body.aud, exp: body.exp, iat: body.iat, expires_in: body.expires_in, role: body.role,
        is_anonymous: body.is_anonymous, foreign: body.foreign, session_id: body.session_id,
      });
      return sendJson(res, 200, { access_token, session_id: s.id, refresh_token: issueRefresh(s) });
    }
    let m = /^\/profiles\/([0-9a-f-]{36})$/.exec(path);
    if (db && m && (req.method === "POST" || req.method === "DELETE")) { // in "SQL", against the real table
      await syncDb();
      if (req.method === "DELETE") { const r = await db.adminQuery("delete from public.profiles where id = $1 returning id", [m[1]]); return sendJson(res, 200, { deleted: r.rows.length > 0 }); }
      if (body.role !== "user" && body.role !== "super_admin") return sendJson(res, 400, { message: "role must be user or super_admin" });
      const r = await db.adminQuery("update public.profiles set role = $2 where id = $1 returning id, role, created_at", [m[1], body.role]);
      return r.rows.length ? sendJson(res, 200, r.rows[0]) : sendJson(res, 404, { message: "no profile row" });
    }
    if (m && req.method === "POST") { // set the role in "SQL"
      const p = profiles.get(m[1]);
      if (!p) return sendJson(res, 404, { message: "no profile row" });
      if (body.role !== "user" && body.role !== "super_admin") return sendJson(res, 400, { message: "role must be user or super_admin" });
      p.role = body.role;
      return sendJson(res, 200, p);
    }
    if (m && req.method === "DELETE") return sendJson(res, 200, { deleted: profiles.delete(m[1]) });
    m = /^\/sessions\/([0-9a-f-]{36})\/expire$/.exec(path);
    if (m && req.method === "POST") { // the session's time-box ran out (Supabase `not_after`): not live, token otherwise still valid
      const s = sessions.get(m[1]);
      if (s) s.not_after = nowSec() - 1;
      return sendJson(res, 200, { expired: !!s });
    }
    m = /^\/sessions\/([0-9a-f-]{36})\/kill$/.exec(path);
    if (m && req.method === "POST") {
      const s = sessions.get(m[1]);
      if (s) s.alive = false;
      return sendJson(res, 200, { killed: !!s });
    }
    m = /^\/factors\/([0-9a-f-]{36})$/.exec(path);
    if (m && req.method === "DELETE") return sendJson(res, 200, { deleted: factors.delete(m[1]) });
    return sendJson(res, 404, { message: "mock: no control route" });
  }

  function seedInfo() {
    return {
      url: server.url,
      issuer: issuer(),
      password, // generated per run; exposed on 127.0.0.1 only
      totpSecret: TEST_TOTP_SECRET,
      users: {
        user: { id: SEED_IDS.user, email: "user@hearthlist.test", role: "user" },
        admin: { id: SEED_IDS.admin, email: "admin@hearthlist.test", role: "super_admin", totpFactorId: FACTOR_IDS.admin },
        oauthAdmin: { id: SEED_IDS.oauthAdmin, email: "oauth-admin@hearthlist.test", role: "super_admin", totpFactorId: FACTOR_IDS.oauthAdmin, note: "no password; sign in via the google authorize redirect with login_hint" },
        noProfile: { id: SEED_IDS.noProfile, email: "no-profile@hearthlist.test", role: null },
      },
    };
  }

  server = await listen(async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    if (!url.pathname.startsWith("/__mock/")) requestLog.push({ method: req.method, path: url.pathname, hasBearer: !!bearer(req), origin: req.headers.origin ?? null, at: iso() });
    if (requestLog.length > 2000) requestLog.shift();
    if (url.pathname.startsWith("/__mock/")) return control(req, res, url, url.pathname.slice(7));
    if (url.pathname.startsWith("/auth/v1/")) return auth(req, res, url, url.pathname.slice(8));
    if (url.pathname.startsWith("/rest/v1/")) return rest(req, res, url, url.pathname.slice(8));
    if (storage && url.pathname.startsWith("/storage/v1/")) return storageRoute(req, res, url, url.pathname.slice(11));
    return sendJson(res, 404, { message: "mock: unknown path" });
  }, opts.port ?? 0, { cors: true });

  return {
    url: server.url,
    port: server.port,
    issuer: issuer(),
    jwksUrl: `${issuer()}/.well-known/jwks.json`,
    password,
    totpSecret: TEST_TOTP_SECRET,
    seed: seedInfo(),
    /** Publishable-shaped dummy key, built at run time. */
    publishableKey: `sb_publishable_${crypto.randomBytes(12).toString("base64url")}`,
    reset: seed,
    /** Wait until users/sessions/factors are mirrored (database-backed mode). */
    sync: syncDb,
    close: server.close,
  };
}
