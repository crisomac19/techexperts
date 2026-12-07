// SUPERSEDED 2026-12-07 for password, cookie and session (the console now uses Supabase Auth; see
// docs/security/auth-and-console-review.md). STILL CURRENT: checkRequestOrigin (review A16). Kept so its tests keep running.
// Agent Console auth for Netlify Functions (OWASP Session Management, CSRF, Password Storage).
import { scrypt as scryptCb, randomBytes, createHmac, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
const scrypt = promisify(scryptCb);

export const COOKIE = "__Host-hl_console";
export const IDLE_MS = 15 * 60 * 1000;
export const ABSOLUTE_MS = 12 * 60 * 60 * 1000;
const SCRYPT = { N: 2 ** 17, r: 8, p: 1 }; // OWASP minimum when Argon2id is unavailable
const maxmem = 256 * 1024 * 1024;           // 128*N*r = 128 MiB needed; Node's default cap is 32 MiB

// ---- password: stored as scrypt$N$r$p$saltB64$hashB64 in CONSOLE_PASSWORD_HASH
export async function hashPassword(password, { N, r, p } = SCRYPT) {
  const salt = randomBytes(16);
  const hash = await scrypt(password.normalize("NFKC"), salt, 32, { N, r, p, maxmem });
  return ["scrypt", N, r, p, salt.toString("base64"), hash.toString("base64")].join("$");
}
export async function verifyPassword(password, stored) {
  const [alg, N, r, p, saltB64, hashB64] = String(stored).split("$");
  if (alg !== "scrypt") return false;
  const expected = Buffer.from(hashB64, "base64");
  const actual = await scrypt(String(password).normalize("NFKC"), Buffer.from(saltB64, "base64"), expected.length, { N: +N, r: +r, p: +p, maxmem });
  return timingSafeEqual(actual, expected);
}

// ---- session cookie: base64url(JSON) + "." + HMAC-SHA256, secret from CONSOLE_SESSION_SECRET
const b64u = (b) => Buffer.from(b).toString("base64url");
const sign = (data, secret) => createHmac("sha256", secret).update(data).digest("base64url");

export function issueSession(secret, now = Date.now()) {
  const payload = b64u(JSON.stringify({ iat: now, last: now, exp: now + ABSOLUTE_MS, nonce: randomBytes(16).toString("hex") }));
  return `${payload}.${sign(payload, secret)}`;
}
export function readSession(token, secret, now = Date.now()) {
  const [payload, mac] = String(token ?? "").split(".");
  if (!payload || !mac) return null;
  const good = Buffer.from(sign(payload, secret));
  const got = Buffer.from(mac);
  if (good.length !== got.length || !timingSafeEqual(good, got)) return null;
  const s = JSON.parse(Buffer.from(payload, "base64url").toString());
  if (now > s.exp || now - s.last > IDLE_MS) return null;
  return s;
}
export function refreshSession(s, secret, now = Date.now()) {
  const payload = b64u(JSON.stringify({ ...s, last: now }));
  return `${payload}.${sign(payload, secret)}`;
}
export const setCookieHeader = (value) => `${COOKIE}=${value}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${ABSOLUTE_MS / 1000}`;

// ---- CSRF: Fetch Metadata first, Origin as mandatory fallback, custom header for API calls
export function checkRequestOrigin(req, siteOrigin) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return { ok: true };
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return { ok: false, reason: `sec-fetch-site ${site}` };
  const origin = req.headers.get("origin");
  if (origin !== siteOrigin) return { ok: false, reason: `origin ${origin}` };
  if (req.headers.get("x-hearthlist-console") !== "1") return { ok: false, reason: "missing custom header" };
  return { ok: true };
}
