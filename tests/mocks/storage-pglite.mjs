// Supabase Storage API slice over PGlite (Quinn). Object rows live in storage.objects and are checked by the REAL
// storage policies as the caller's role; the bytes live in memory. Test use only.
//
// Implemented (what storage-js 2.x sends for ADR 0005 §6): upload (POST, multipart or raw body, x-upsert),
// download (GET /object/authenticated/<bucket>/<path>), remove (DELETE /object/<bucket> {prefixes}), list
// (POST /object/list/<bucket>), createSignedUrl + the signed GET (kept for pros later; v2 members use download()).
// Enforced like the hosted API: bucket exists, file_size_limit (413), allowed_mime_types (415), duplicate without
// upsert (409), RLS on insert/select/update/delete as the caller (denied insert is HTTP 400 with body statusCode
// "403" on the hosted API as far as is known; unverified, so the mock answers 403 with the same body).
// Approximation: a denied SELECT answers 404 `Object not found`, which is what the hosted API does for rows RLS hides.
import crypto from "node:crypto";

const err = (status, error, message) => ({ status, body: { statusCode: String(status), error, message } });

export function createStorage(db, { signToken, verifyToken } = {}) {
  const blobs = new Map(); // `${bucket}/${name}` -> { bytes:Buffer, mime }
  const reset = () => blobs.clear();
  const key = (b, n) => `${b}/${n}`;

  function parsePath(rest) { // rest after /storage/v1/object
    const parts = rest.split("/").filter(Boolean).map(decodeURIComponent);
    return parts;
  }

  async function bodyOf(req, buf) {
    const ct = String(req.headers["content-type"] ?? "");
    if (ct.startsWith("multipart/form-data")) {
      const form = await new Response(buf, { headers: { "content-type": ct } }).formData();
      for (const [k, v] of form.entries()) if (typeof v !== "string") return { bytes: Buffer.from(await v.arrayBuffer()), mime: v.type || "application/octet-stream" };
      return { bytes: Buffer.alloc(0), mime: "application/octet-stream" };
    }
    return { bytes: buf, mime: ct.split(";")[0] || "application/octet-stream" };
  }

  /** @returns {{status, body?, bytes?, mime?}} */
  async function handle(req, url, rest, who, buf) {
    const session = who.isAnon ? db.asAnon() : db.as(who.claims);
    const method = req.method;
    try {
      // ----- upload / update -----
      let m = /^\/object\/([^/]+)\/(.+)$/.exec(rest);
      if (m && (method === "POST" || method === "PUT") && m[1] !== "sign" && m[1] !== "list") {
        const bucket = decodeURIComponent(m[1]); const name = decodeURIComponent(m[2]);
        const upsert = String(req.headers["x-upsert"] ?? "false") === "true" || method === "PUT";
        const b = (await db.adminQuery("select file_size_limit, allowed_mime_types from storage.buckets where id = $1", [bucket])).rows[0];
        if (!b) return err(404, "Bucket not found", "Bucket not found");
        const { bytes, mime } = await bodyOf(req, buf);
        if (b.file_size_limit && bytes.length > Number(b.file_size_limit)) return err(413, "Payload too large", "The object exceeded the maximum allowed size");
        if (b.allowed_mime_types?.length && !b.allowed_mime_types.includes(mime)) return err(415, "invalid_mime_type", `mime type ${mime} is not supported`);
        try {
          await session.tx(async (run) => {
            const meta = JSON.stringify({ size: bytes.length, mimetype: mime, cacheControl: "max-age=3600", eTag: crypto.createHash("md5").update(bytes).digest("hex") });
            const owner = who.claims?.sub ?? null;
            if (upsert) await run(`insert into storage.objects (bucket_id, name, owner, owner_id, metadata) values ($1, $2, $3::uuid, $3, $4::jsonb)
              on conflict (bucket_id, name) do update set metadata = excluded.metadata, updated_at = now()`, [bucket, name, owner, meta]);
            else await run("insert into storage.objects (bucket_id, name, owner, owner_id, metadata) values ($1, $2, $3::uuid, $3, $4::jsonb)", [bucket, name, owner, meta]);
          });
        } catch (e) {
          if (e.code === "42501") return err(403, "Unauthorized", "new row violates row-level security policy");
          if (e.code === "23505") return err(409, "Duplicate", "The resource already exists");
          throw e;
        }
        blobs.set(key(bucket, name), { bytes, mime });
        return { status: 200, body: { Id: crypto.randomUUID(), Key: `${bucket}/${name}` } };
      }
      // ----- download -----
      m = /^\/object\/(?:authenticated\/)?([^/]+)\/(.+)$/.exec(rest);
      if (m && method === "GET" && m[1] !== "sign" && m[1] !== "public" && m[1] !== "list") {
        const bucket = decodeURIComponent(m[1]); const name = decodeURIComponent(m[2]);
        const seen = await session.tx(async (run) => (await run("select 1 from storage.objects where bucket_id = $1 and name = $2", [bucket, name])).rows.length);
        const blob = blobs.get(key(bucket, name));
        if (!seen || !blob) return err(404, "not_found", "Object not found");
        return { status: 200, bytes: blob.bytes, mime: blob.mime };
      }
      // ----- sign (create) -----
      m = /^\/object\/sign\/([^/]+)\/(.+)$/.exec(rest);
      if (m && method === "POST") {
        const bucket = decodeURIComponent(m[1]); const name = decodeURIComponent(m[2]);
        const seen = await session.tx(async (run) => (await run("select 1 from storage.objects where bucket_id = $1 and name = $2", [bucket, name])).rows.length);
        if (!seen) return err(404, "not_found", "Object not found");
        const expiresIn = Number((await readJsonLoose(buf)).expiresIn ?? 60);
        const token = signToken({ url: key(bucket, name), exp: Math.floor(Date.now() / 1000) + expiresIn });
        return { status: 200, body: { signedURL: `/object/sign/${bucket}/${name}?token=${token}` } };
      }
      // ----- sign (use): no auth, the token is the credential -----
      if (m && method === "GET") {
        const tok = url.searchParams.get("token");
        let claims; try { claims = verifyToken(tok); } catch { return err(400, "InvalidJWT", "jwt malformed or expired"); }
        const bucket = decodeURIComponent(m[1]); const name = decodeURIComponent(m[2]);
        if (claims.url !== key(bucket, name)) return err(400, "InvalidSignature", "token does not match this object");
        const blob = blobs.get(key(bucket, name));
        return blob ? { status: 200, bytes: blob.bytes, mime: blob.mime } : err(404, "not_found", "Object not found");
      }
      // ----- remove -----
      m = /^\/object\/([^/]+)$/.exec(rest);
      if (m && method === "DELETE") {
        const bucket = decodeURIComponent(m[1]);
        const { prefixes = [] } = await readJsonLoose(buf);
        const out = await session.tx(async (run) => (await run("delete from storage.objects where bucket_id = $1 and name = any($2::text[]) returning name, id, bucket_id", [bucket, prefixes])).rows);
        for (const r of out) blobs.delete(key(bucket, r.name));
        return { status: 200, body: out };
      }
      // ----- list -----
      m = /^\/object\/list\/([^/]+)$/.exec(rest);
      if (m && method === "POST") {
        const bucket = decodeURIComponent(m[1]);
        const { prefix = "", limit = 100, offset = 0 } = await readJsonLoose(buf);
        const pre = prefix ? `${prefix.replace(/\/$/, "")}/` : "";
        const rows = await session.tx(async (run) => (await run("select name, id, created_at, updated_at, metadata from storage.objects where bucket_id = $1 and name like $2 || '%' order by name limit $3 offset $4", [bucket, pre.replace(/[%_\\]/g, "\\$&"), limit, offset])).rows);
        return { status: 200, body: rows.map((r) => ({ ...r, name: r.name.slice(pre.length) })) };
      }
      return err(404, "not_found", `mock: no storage route ${method} ${rest}`);
    } catch (e) {
      if (e.code && /^[0-9A-Z]{5}$/.test(e.code)) return err(e.code === "42501" ? 403 : 400, "DatabaseError", e.message);
      throw e;
    }
  }
  async function readJsonLoose(buf) { try { return JSON.parse(buf.toString("utf8") || "{}"); } catch { return {}; } }
  return { handle, reset, blobs };
}
