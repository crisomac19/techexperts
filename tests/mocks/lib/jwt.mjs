// ES256 JWT signing and a JWKS document, using node:crypto only.
import crypto from "node:crypto";

const b64u = (b) => Buffer.from(b).toString("base64url");

export function makeKeyPair(kid = `mock-${crypto.randomBytes(4).toString("hex")}`) {
  const { privateKey, publicKey } = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = { ...publicKey.export({ format: "jwk" }), kid, alg: "ES256", use: "sig", key_ops: ["verify"] };
  return { kid, privateKey, publicKey, jwk };
}

export function sign(payload, { privateKey, kid }) {
  const header = { alg: "ES256", typ: "JWT", kid };
  const data = `${b64u(JSON.stringify(header))}.${b64u(JSON.stringify(payload))}`;
  const sig = crypto.sign("sha256", Buffer.from(data), { key: privateKey, dsaEncoding: "ieee-p1363" });
  return `${data}.${b64u(sig)}`;
}

/** Returns the payload, or throws Error with .code in {"malformed","bad_signature","expired","unknown_kid"}. */
export function verify(token, keys, nowSec = Math.floor(Date.now() / 1000)) {
  const fail = (code) => Object.assign(new Error(code), { code });
  const parts = String(token).split(".");
  if (parts.length !== 3) throw fail("malformed");
  let header, payload;
  try {
    header = JSON.parse(Buffer.from(parts[0], "base64url"));
    payload = JSON.parse(Buffer.from(parts[1], "base64url"));
  } catch {
    throw fail("malformed");
  }
  if (header.alg !== "ES256") throw fail("bad_signature"); // never accept "none" or HS*
  const key = keys.find((k) => k.kid === header.kid);
  if (!key) throw fail("unknown_kid");
  const ok = crypto.verify(
    "sha256",
    Buffer.from(`${parts[0]}.${parts[1]}`),
    { key: key.publicKey, dsaEncoding: "ieee-p1363" },
    Buffer.from(parts[2], "base64url"),
  );
  if (!ok) throw fail("bad_signature");
  if (typeof payload.exp === "number" && payload.exp <= nowSec) throw fail("expired");
  return payload;
}
