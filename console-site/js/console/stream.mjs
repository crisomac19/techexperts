// Reading the chat's NDJSON stream and parsing replies. Pure (no DOM), so node --test runs it.

/** Yields one parsed object per line of an NDJSON byte stream. A broken line is skipped, never shown. */
export async function* ndjson(body) {
  const reader = body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let nl;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line) continue;
        try { yield JSON.parse(line); } catch { /* not JSON: ignore */ }
      }
    }
    buf += dec.decode();
    if (buf.trim()) { try { yield JSON.parse(buf.trim()); } catch { /* ignore */ } }
  } finally {
    try { reader.releaseLock(); } catch { /* already released */ }
  }
}

export const TERMINAL = new Set(["done", "handoff", "error"]);

/** Split a reply into text and ``` code blocks (Wren 5.1: a simple client-side parse; rendered with textContent). */
export function splitCodeBlocks(text) {
  const parts = [];
  const re = /```[^\n`]*\n?([\s\S]*?)(?:```|$)/g;
  let last = 0, m;
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push({ type: "text", text: text.slice(last, m.index) });
    parts.push({ type: "code", text: m[1].replace(/\n$/, "") });
    last = re.lastIndex;
    if (m[0] === "") re.lastIndex++;
  }
  if (last < text.length) parts.push({ type: "text", text: text.slice(last) });
  return parts.filter((p) => p.type === "code" || p.text !== "");
}

/**
 * The history the server accepts (docs/api/console.md section 3): alternating turns, starting and ending with "user",
 * non-empty strings, at most 40 turns, 20,000 characters each and 100,000 in total. Oldest turns are dropped first.
 */
export function toHistory(turns, { maxTurns = 40, maxEach = 20_000, maxTotal = 100_000 } = {}) {
  const out = [];
  for (const t of turns) {
    const content = String(t.content ?? "").slice(0, maxEach) || (t.role === "assistant" ? "(no text in this reply)" : "");
    if (!content) continue;
    if (out.length && out.at(-1).role === t.role) out.at(-1).content = `${out.at(-1).content}\n\n${content}`.slice(0, maxEach);
    else out.push({ role: t.role, content });
  }
  while (out.length && out[0].role !== "user") out.shift();
  const total = () => out.reduce((n, t) => n + t.content.length, 0);
  while (out.length > maxTurns || total() > maxTotal) { out.splice(0, out.length > 1 ? 2 : 1); }
  return out;
}
