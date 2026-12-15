// A scripted /api/tim for browser specs (docs/api/tim.md). Test use only: binds 127.0.0.1, port chosen by the OS.
// It applies the server's own body rules (validateBody from netlify/lib/tim-common.mjs, imported by the test side only), so a page that
// sends a bad thread gets the same 400 the function would give. Replies are scripted per request:
//   { status, json, headers }                 a JSON error before the stream (429 bodies, 503, 403 no_household, ...)
//   { lines: [[delayMs, obj | "raw text"]], hang?: true }   an NDJSON stream; each line is written after its delay; `hang` never ends it
// Every request is recorded: { n, headers, body, raw }.
import http from "node:http";
import { validateBody } from "../../netlify/lib/tim-common.mjs";

export const nd = (...objs) => objs.map((o) => [0, o]);
export const JSON_HEADERS = { "content-type": "application/json", "cache-control": "no-store" };

export async function startTimStub() {
  const requests = [];
  let handler = () => ({ lines: nd({ type: "level", level: "diy" }, { type: "text", text: "Fine.\n" }, { type: "done", truncated: false }) });
  const open = new Set();
  const server = http.createServer(async (req, res) => {
    const cors = { "access-control-allow-origin": req.headers.origin ?? "*", "access-control-allow-headers": "authorization, content-type, accept", "access-control-allow-methods": "POST" };
    if (req.method === "OPTIONS") { res.writeHead(204, cors); return res.end(); }
    let raw = ""; for await (const c of req) raw += c;
    let body = null; try { body = JSON.parse(raw); } catch { /* recorded as null */ }
    const rec = { n: requests.length + 1, headers: req.headers, body, raw };
    requests.push(rec);
    const v = validateBody(body);
    if (v.error) { res.writeHead(400, { ...JSON_HEADERS, ...cors }); return res.end(JSON.stringify({ error: v.error })); }
    const r = await handler(rec);
    if (r.json !== undefined || r.status) { res.writeHead(r.status ?? 200, { ...JSON_HEADERS, ...cors, ...(r.headers ?? {}) }); return res.end(JSON.stringify(r.json ?? {})); }
    res.writeHead(200, { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store", ...cors });
    open.add(res); res.on("close", () => open.delete(res));
    for (const [ms, l] of r.lines ?? []) {
      if (ms) await new Promise((ok) => setTimeout(ok, ms));
      if (res.destroyed) return;
      res.write(typeof l === "string" ? l : JSON.stringify(l) + "\n");
    }
    if (!r.hang) res.end();
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const url = `http://127.0.0.1:${server.address().port}/api/tim`;
  return {
    url, requests,
    script(fn) { handler = typeof fn === "function" ? fn : () => fn; },
    reset() { requests.length = 0; },
    async close() { for (const r of open) r.destroy(); await new Promise((ok) => server.close(ok)); },
  };
}
