// Line diff for the proposal review (docs/design/flows/agent-console.md section 7.2). Pure: no DOM, so node --test can run it.
// Computed in the browser from the parsed canonical proposal's `before` and `content` only (docs/api/console.md section 6).

export const CONTEXT = 3;          // unchanged lines kept around each change
export const NEW_FILE_SHOWN = 200; // a new or deleted file shows this many lines, then "Show the rest"
export const BIG_FILE = 400;       // more changed lines than this: the file starts folded ("Not opened yet")
const MAX_EDIT = 4000;             // Myers search bound; past it the middle is shown as all removed then all added (still exact, just less tidy)

/** Split text into lines the way a reader sees them. A final newline does not make an extra empty line. */
export function splitLines(text) {
  if (text === null || text === undefined || text === "") return [];
  const lines = String(text).split(/\r\n|\n|\r/);
  if (lines.at(-1) === "") lines.pop();
  return lines;
}

/** Myers O(ND) on the middle part after trimming the common prefix and suffix. Returns [{ op: " "|"-"|"+", text, oldNo, newNo }]. */
export function diffLines(beforeText, afterText) {
  const a = splitLines(beforeText), b = splitLines(afterText);
  let pre = 0;
  while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++;
  let suf = 0;
  while (suf < a.length - pre && suf < b.length - pre && a[a.length - 1 - suf] === b[b.length - 1 - suf]) suf++;
  const A = a.slice(pre, a.length - suf), B = b.slice(pre, b.length - suf);
  const mid = myers(A, B) ?? [...A.map((t) => ["-", t]), ...B.map((t) => ["+", t])];
  const out = [];
  let o = 0, n = 0;
  const push = (op, text) => out.push({ op, text, oldNo: op === "+" ? null : ++o, newNo: op === "-" ? null : ++n });
  for (let i = 0; i < pre; i++) push(" ", a[i]);
  for (const [op, t] of mid) push(op, t);
  for (let i = a.length - suf; i < a.length; i++) push(" ", a[i]);
  return out;
}

function myers(A, B) {
  const N = A.length, M = B.length, max = N + M;
  if (max === 0) return [];
  if (N === 0) return B.map((t) => ["+", t]);
  if (M === 0) return A.map((t) => ["-", t]);
  const off = max, v = new Int32Array(2 * max + 2), trace = [];
  for (let d = 0; d <= Math.min(max, MAX_EDIT); d++) {
    trace.push(v.slice());
    for (let k = -d; k <= d; k += 2) {
      let x = (k === -d || (k !== d && v[off + k - 1] < v[off + k + 1])) ? v[off + k + 1] : v[off + k - 1] + 1;
      let y = x - k;
      while (x < N && y < M && A[x] === B[y]) { x++; y++; }
      v[off + k] = x;
      if (x >= N && y >= M) return backtrack(trace, A, B, off, d);
    }
  }
  return null;
}

function backtrack(trace, A, B, off, dEnd) {
  const ops = [];
  let x = A.length, y = B.length;
  for (let d = dEnd; d > 0; d--) {
    const v = trace[d], k = x - y;
    const prevK = (k === -d || (k !== d && v[off + k - 1] < v[off + k + 1])) ? k + 1 : k - 1;
    const prevX = v[off + prevK], prevY = prevX - prevK;
    while (x > prevX && y > prevY) { ops.push([" ", A[x - 1]]); x--; y--; }
    if (x === prevX) ops.push(["+", B[y - 1]]); else ops.push(["-", A[x - 1]]);
    x = prevX; y = prevY;
  }
  while (x > 0 && y > 0) { ops.push([" ", A[x - 1]]); x--; y--; }
  return ops.reverse();
}

export const countChanges = (lines) => lines.reduce((c, l) => (l.op === "+" ? { ...c, added: c.added + 1 } : l.op === "-" ? { ...c, removed: c.removed + 1 } : c), { added: 0, removed: 0 });

/**
 * Group lines for display: runs of unchanged lines longer than 2 * CONTEXT fold into one { fold: [...] } block,
 * keeping CONTEXT lines on each side of a change. Leading and trailing unchanged runs keep CONTEXT lines next to the change.
 */
export function foldUnchanged(lines, context = CONTEXT) {
  const out = [];
  let i = 0;
  while (i < lines.length) {
    if (lines[i].op !== " ") { out.push(lines[i]); i++; continue; }
    let j = i;
    while (j < lines.length && lines[j].op === " ") j++;
    const run = lines.slice(i, j), atStart = i === 0, atEnd = j === lines.length;
    const keepHead = atStart ? 0 : context, keepTail = atEnd ? 0 : context;
    if (run.length > keepHead + keepTail + 1) {
      out.push(...run.slice(0, keepHead));
      out.push({ fold: run.slice(keepHead, run.length - keepTail) });
      out.push(...run.slice(run.length - keepTail));
    } else out.push(...run);
    i = j;
  }
  return out;
}

/** Everything the review page needs for one file of a parsed canonical proposal. */
export function fileView(file) {
  const lines = diffLines(file.before, file.content);
  const { added, removed } = countChanges(lines);
  const kind = file.action === "create" ? "new" : file.action === "delete" ? "deleted" : "changed";
  return { path: file.path, kind, lines, added, removed, big: added + removed > BIG_FILE };
}

/** Parse the canonical text exactly as stored. Throws on anything that is not a v1 proposal. */
export function parseCanonical(canonical) {
  const p = JSON.parse(canonical);
  if (!p || p.v !== 1 || !Array.isArray(p.files) || typeof p.title !== "string") throw new Error("not a v1 proposal");
  for (const f of p.files) if (typeof f.path !== "string" || !["create", "update", "delete"].includes(f.action)) throw new Error("bad file");
  return p;
}

/** SHA-256 of the exact canonical string, lowercase hex (Web Crypto; also in Node 20+). */
export async function sha256Hex(text) {
  const buf = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
