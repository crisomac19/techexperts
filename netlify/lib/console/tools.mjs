// The console's only tools (agent-security control 6): list_files, read_file, propose_change. Strict schemas; every input is
// validated again here (policy.mjs), because a schema is a hint to the model, not a security control.
import { checkReadPath, checkWritePath, checkProposalFiles, isPlainText, redactSecrets, proposalTextReason } from "./policy.mjs";

export const READ_MAX_CHARS = 100_000;
export const READ_MAX_BYTES = 1024 * 1024;
export const LIST_MAX_ENTRIES = 500;
export const MAX_PROPOSALS_PER_TURN = 3;
const TITLE_MAX = 100, SUMMARY_MAX = 2000;

// Strict tool schemas: no length or count keywords (limits are enforced on the server instead), every property required.
export const TOOLS = Object.freeze([
  {
    name: "list_files",
    description: "List one folder of the Hearthlist repository at the commit this turn started on. Use \"\" for the repository root. Some secret-like paths are hidden.",
    strict: true,
    input_schema: { type: "object", properties: { path: { type: "string", description: "Folder path relative to the repository root, no leading slash" } }, required: ["path"], additionalProperties: false },
  },
  {
    name: "read_file",
    description: "Read one UTF-8 text file of the Hearthlist repository at the commit this turn started on. Files over 100,000 characters are cut. Secret-looking strings are redacted.",
    strict: true,
    input_schema: { type: "object", properties: { path: { type: "string", description: "File path relative to the repository root" } }, required: ["path"], additionalProperties: false },
  },
  {
    name: "propose_change",
    description: "Propose a change for the owner to review: the FULL new content of each file (not a patch). Nothing is committed; the owner reads the diff and approves or rejects it. Limits: title up to 100 characters on one line, summary up to 2,000 characters, 1 to 20 files, 200 KB of new content, only paths in your write area. Use action \"create\" for a new file, \"update\" to replace an existing file, \"delete\" to remove one (content null).",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        title: { type: "string", description: "Short commit title" },
        summary: { type: "string", description: "What changes and why, for the owner" },
        files: {
          type: "array",
          items: {
            type: "object",
            properties: {
              path: { type: "string" },
              action: { type: "string", enum: ["create", "update", "delete"] },
              // anyOf, not type: ["string","null"] (Rafa P6-1: the array form isn't listed for strict mode). First real run: confirm accepted.
              content: { anyOf: [{ type: "string" }, { type: "null" }], description: "Full new file content; null for delete" },
            },
            required: ["path", "action", "content"],
            additionalProperties: false,
          },
        },
      },
      required: ["title", "summary", "files"],
      additionalProperties: false,
    },
  },
]);

const decodeText = (bytes) => {
  if (!bytes) return null;
  try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { return null; }
};

export const REFUSED_CONTENT_MARKER = "[content removed: refused]";

// The tool_use input as it stays in the conversation after a refusal: same shape (strict schema), the title, the summary and every
// file's content replaced by the marker. Paths and actions stay, so the model can see what it tried.
export function redactProposalInput(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return {};
  const files = Array.isArray(input.files)
    ? input.files.map((f) => (f && typeof f === "object" && !Array.isArray(f) ? { ...f, content: typeof f.content === "string" ? REFUSED_CONTENT_MARKER : f.content ?? null } : f))
    : input.files;
  const out = { ...input, files };
  if (typeof input.title === "string") out.title = REFUSED_CONTENT_MARKER;
  if (typeof input.summary === "string") out.summary = REFUSED_CONTENT_MARKER;
  return out;
}

// ctx: { agent, baseSha, gh, proposals, onEvent, state: { proposals: n } }
// Returns { content, is_error } for the tool_result block.
export async function runTool(name, input, ctx) {
  const fail = (msg) => ({ content: msg, is_error: true });
  if (input === null || typeof input !== "object" || Array.isArray(input)) return fail("Tool input must be an object.");

  if (name === "list_files" || name === "read_file") {
    const keys = Object.keys(input);
    if (keys.length !== 1 || keys[0] !== "path") return fail("Send exactly one field: path.");
    const r = checkReadPath(input.path, { allowRoot: name === "list_files" });
    const shown = typeof input.path === "string" ? input.path.slice(0, 300) : "";
    if (!r.ok) { await ctx.onEvent({ type: "tool", name, path: shown, ok: false, reason: r.reason }); return fail(`Not allowed: ${r.reason}.`); }
    const got = await ctx.gh.contents(r.path, ctx.baseSha);
    if (name === "list_files") {
      if (!got || got.type !== "dir") { await ctx.onEvent({ type: "tool", name, path: r.path, ok: false, reason: "not a folder" }); return fail("No such folder."); }
      const entries = got.entries.filter((e) => checkReadPath(e.path).ok).slice(0, LIST_MAX_ENTRIES);
      await ctx.onEvent({ type: "tool", name, path: r.path, ok: true });
      return { content: entries.map((e) => `${e.type === "dir" ? "dir " : "file"} ${e.path}${e.type === "dir" ? "/" : ` (${e.size} bytes)`}`).join("\n") || "(empty folder)" };
    }
    if (!got || got.type !== "file") { await ctx.onEvent({ type: "tool", name, path: r.path, ok: false, reason: "not a file" }); return fail("No such file."); }
    if ((got.size ?? 0) > READ_MAX_BYTES || !got.bytes) { await ctx.onEvent({ type: "tool", name, path: r.path, ok: false, reason: "too big" }); return fail("That file is too big to read here (over 1 MB)."); }
    const text = decodeText(got.bytes);
    if (text === null || !isPlainText(text)) { await ctx.onEvent({ type: "tool", name, path: r.path, ok: false, reason: "not text" }); return fail("That is not a UTF-8 text file."); }
    await ctx.onEvent({ type: "tool", name, path: r.path, ok: true });
    const safe = redactSecrets(text);
    return { content: safe.length > READ_MAX_CHARS ? `${safe.slice(0, READ_MAX_CHARS)}\n[cut at ${READ_MAX_CHARS} characters]` : safe || "(empty file)" };
  }

  if (name === "propose_change") {
    // Every refusal asks the loop to scrub the file contents from this tool_use in the history (redactInput): a refused proposal
    // may carry a secret (content check) or content that was never scanned (path refused first), and must not be sent back.
    const refuse = async (reason, path) => {
      await ctx.onEvent({ type: "refused", tool: "propose_change", reason, ...(path ? { path } : {}) });
      return { ...fail(`Proposal refused: ${reason}${path ? ` (${path})` : ""}.`), redactInput: true };
    };
    if (ctx.state.proposals >= MAX_PROPOSALS_PER_TURN) return refuse("at most 3 proposals per turn");
    const keys = Object.keys(input).sort().join(",");
    if (keys !== "files,summary,title") return refuse("send exactly title, summary and files");
    const { title, summary, files } = input;
    if (typeof title !== "string" || !title.trim() || title.length > TITLE_MAX || /[\u0000-\u001F\u007F]/.test(title)) return refuse("the title must be 1 to 100 characters on one line");
    if (typeof summary !== "string" || summary.length > SUMMARY_MAX || !isPlainText(summary)) return refuse("the summary must be plain text up to 2,000 characters");
    const textWhy = proposalTextReason({ title, summary });
    if (textWhy) return refuse(textWhy);
    if (!Array.isArray(files)) return refuse("files must be a list");
    for (const f of files) {
      if (!f || typeof f !== "object" || Object.keys(f).sort().join(",") !== "action,content,path") return refuse("each file needs exactly path, action and content");
    }
    const first = checkProposalFiles(files, ctx.agent.name);
    if (!first.ok) return refuse(first.reason, first.path);

    // Read each file's current text and blob sha at the base commit, so the hash covers both sides of the diff.
    const full = [];
    for (const f of files) {
      const path = checkWritePath(f.path, ctx.agent.name).path;
      const cur = await ctx.gh.contents(path, ctx.baseSha);
      if (cur && cur.type !== "file") return refuse("that path is a folder", path);
      if (f.action === "create" && cur) return refuse("the file already exists; use update", path);
      if (f.action !== "create" && !cur) return refuse("the file does not exist; use create", path);
      let before = null;
      if (cur) {
        if ((cur.size ?? 0) > READ_MAX_BYTES || !cur.bytes) return refuse("the current file is too big for a console proposal", path);
        before = decodeText(cur.bytes);
        if (before === null || !isPlainText(before)) return refuse("the current file is not plain text", path);
      }
      full.push({ path, action: f.action, beforeSha: cur ? cur.sha : null, before, content: f.action === "delete" ? null : f.content });
    }
    const second = checkProposalFiles(full, ctx.agent.name); // now with `before`, which must not hold a secret either
    if (!second.ok) return refuse(second.reason, second.path);

    let saved;
    try {
      saved = await ctx.proposals.create({ agent: ctx.agent.name, title: title.trim(), summary, baseSha: ctx.baseSha, files: full });
    } catch (err) {
      if (err instanceof RangeError) return refuse("the proposal is too large to store");
      throw err;
    }
    ctx.state.proposals += 1;
    await ctx.onEvent({ type: "proposal", id: saved.id, title: title.trim(), files: full.length, paths: full.map((f) => f.path).sort() });
    return { content: `Proposal ${saved.id} saved for the owner's review. Nothing is committed.` };
  }

  return fail(`Unknown tool: ${String(name).slice(0, 40)}.`);
}
