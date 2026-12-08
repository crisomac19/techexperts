// The one place console functions build responses (docs/04-agent-console.md section 2.2, A50, A18).
// Netlify [[headers]] rules do not reach function responses, so every console response, errors and streams included,
// carries these three headers. No Access-Control-* header is ever set.
export const CONSOLE_HEADERS = Object.freeze({
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex",
});

export function json(body, status = 200, extra = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...extra, ...CONSOLE_HEADERS },
  });
}

// Newline-delimited JSON stream (one event object per line). `body` is a ReadableStream of bytes.
export function stream(body, status = 200) {
  return new Response(body, {
    status,
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", ...CONSOLE_HEADERS },
  });
}

export const error = (status, code, extra = {}, headers = {}) => json({ error: code, ...extra }, status, headers);
export const methodNotAllowed = (allow) => error(405, "method_not_allowed", {}, { Allow: allow });
export const badRequest = (message) => error(400, "bad_request", message ? { message } : {});
export const notFound = () => error(404, "not_found");
export const serverError = () => error(500, "server_error");

// Read a request body as text with a byte cap. Returns null when it is too large.
export async function readCappedText(req, maxBytes) {
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) return null;
  const buf = new Uint8Array(await req.arrayBuffer());
  if (buf.byteLength > maxBytes) return null;
  return new TextDecoder("utf-8", { fatal: false }).decode(buf);
}
