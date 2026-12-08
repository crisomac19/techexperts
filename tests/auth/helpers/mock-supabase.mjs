// A tiny local stand-in for the three Supabase surfaces the guard touches, so the REAL @supabase/supabase-js runs in tests:
// the JWKS (ES256), PostgREST profiles and the session_is_live RPC, and /auth/v1/user. Tokens are minted here with a throwaway key.
import http from "node:http";
import { generateKeyPairSync, sign } from "node:crypto";

const b64u = (b) => Buffer.from(b).toString("base64url");

export async function startMockSupabase({ roles = {}, dead = new Set() } = {}) {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const kid = "test-key-1";
  const jwk = { ...publicKey.export({ format: "jwk" }), kid, alg: "ES256", use: "sig", key_ops: ["verify"] };
  const requests = [];
  const subOf = (auth) => { try { return JSON.parse(Buffer.from(String(auth).split(".")[1], "base64url")).sub; } catch { return null; } };
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, "http://x");
    requests.push({ method: req.method, path: u.pathname, search: u.search, auth: req.headers.authorization ?? null, apikey: req.headers.apikey ?? null });
    const send = (code, obj) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(obj)); };
    const token = (req.headers.authorization ?? "").replace(/^Bearer /, "");
    if (u.pathname === "/auth/v1/.well-known/jwks.json") return send(200, { keys: [jwk] });
    if (u.pathname === "/auth/v1/user") return send(200, { id: subOf(token) });
    if (u.pathname === "/rest/v1/profiles") {
      const id = (u.searchParams.get("id") ?? "").replace(/^eq\./, "");
      return send(200, token && subOf(token) === id && roles[id] ? [{ role: roles[id] }] : []); // imitates the own-row select policy
    }
    if (u.pathname === "/rest/v1/rpc/session_is_live") return send(200, token ? !dead.has(subOf(token)) : false);
    send(404, { message: "not mocked" });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${server.address().port}`;
  const mint = (claims, { alg = "ES256", key = privateKey } = {}) => {
    const head = b64u(JSON.stringify({ alg, typ: "JWT", kid }));
    const payload = b64u(JSON.stringify({ iss: `${url}/auth/v1`, aud: "authenticated", role: "authenticated", is_anonymous: false, ...claims }));
    const sig = sign("sha256", Buffer.from(`${head}.${payload}`), { key, dsaEncoding: "ieee-p1363" });
    return `${head}.${payload}.${b64u(sig)}`;
  };
  return { url, requests, mint, close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }) };
}
