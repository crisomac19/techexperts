// Tiny helpers shared by the mock servers. Plain node:http, no dependencies.
import http from "node:http";
import { assertDevOnly } from "./tripwire.mjs";

export async function readBody(req, limit = 5 * 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw Object.assign(new Error("body too large"), { status: 413 });
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

export async function readJson(req) {
  const buf = await readBody(req);
  if (buf.length === 0) return {};
  const ct = String(req.headers["content-type"] || "");
  const text = buf.toString("utf8");
  if (ct.includes("application/x-www-form-urlencoded")) return Object.fromEntries(new URLSearchParams(text));
  try {
    return JSON.parse(text);
  } catch {
    throw Object.assign(new Error("invalid JSON"), { status: 400 });
  }
}

export function sendJson(res, status, body, headers = {}) {
  const text = body === undefined ? "" : JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(text),
    ...headers,
  });
  res.end(text);
}

export function bearer(req) {
  const m = /^Bearer\s+(.+)$/i.exec(String(req.headers.authorization || ""));
  return m ? m[1].trim() : null;
}

/** Start a server on 127.0.0.1 only (never 0.0.0.0). port 0 picks a free port. */
export function listen(handler, port = 0, { cors = false } = {}) {
  assertDevOnly();
  const server = http.createServer(async (req, res) => {
    // Only the Supabase mock opts in: the browser app (localhost:8888) calls it cross-origin, as it does the real one (which answers ACAO *).
    // The Anthropic and GitHub mocks are called from functions, never from a browser, so they send no CORS headers.
    if (cors) {
      res.setHeader("access-control-allow-origin", "*");
      res.setHeader("access-control-expose-headers", "*");
    }
    if (cors && req.method === "OPTIONS") {
      res.writeHead(204, { "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS", "access-control-allow-headers": String(req.headers["access-control-request-headers"] || "*"), "access-control-max-age": "600" });
      return res.end();
    }
    try {
      await handler(req, res);
    } catch (err) {
      if (!res.headersSent) sendJson(res, err.status || 500, { message: err.message || "mock error" });
      else res.end();
    }
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => {
      const { port: p } = server.address();
      resolve({
        server,
        port: p,
        url: `http://127.0.0.1:${p}`,
        close: () =>
          new Promise((r) => {
            server.closeAllConnections?.();
            server.close(() => r());
          }),
      });
    });
  });
}
