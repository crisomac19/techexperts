// Agent Console tool loop (Claude tool-use docs): read-only tools + propose_change.
// The function never commits here; Approve does that later after the owner reviews the diff.
import Anthropic from "@anthropic-ai/sdk";

export const MODEL = "claude-opus-5-5";

export const TOOLS = [
  {
    name: "read_file",
    description: "Read a UTF-8 text file from the Hearthlist repo at the current main commit. Only allowed paths can be read.",
    input_schema: { type: "object", properties: { path: { type: "string" } }, required: ["path"], additionalProperties: false },
  },
  {
    name: "propose_change",
    description: "Propose full new contents for one or more files. Nothing is committed; the owner reviews the diff first.",
    input_schema: {
      type: "object",
      properties: {
        message: { type: "string", maxLength: 200 },
        files: {
          type: "array", minItems: 1, maxItems: 20,
          items: { type: "object", properties: { path: { type: "string" }, content: { type: "string" } }, required: ["path", "content"], additionalProperties: false },
        },
      },
      required: ["message", "files"],
      additionalProperties: false,
    },
  },
];

/**
 * @param {object} o
 * @param {Anthropic} o.client
 * @param {(path:string)=>Promise<string>} o.readFile   repo reader (already allow-listed)
 * @param {(path:string)=>boolean} o.isAllowed          server-side path allow-list
 */
export async function runAgent({ client, task, readFile, isAllowed, maxTurns = 12, system }) {
  const messages = [{ role: "user", content: task }];
  let proposal = null;
  for (let turn = 0; turn < maxTurns; turn++) {
    const res = await client.messages.create({ model: MODEL, max_tokens: 4096, system, tools: TOOLS, messages });
    messages.push({ role: "assistant", content: res.content }); // append exactly as returned
    if (res.stop_reason !== "tool_use") {
      return { stopReason: res.stop_reason, proposal, usage: res.usage, turns: turn + 1 };
    }
    const results = [];
    for (const block of res.content.filter((b) => b.type === "tool_use")) {
      results.push(await runTool(block));
    }
    messages.push({ role: "user", content: results }); // one tool_result per tool_use
  }
  return { stopReason: "max_turns", proposal, turns: maxTurns };

  async function runTool({ id, name, input }) {
    const fail = (msg) => ({ type: "tool_result", tool_use_id: id, is_error: true, content: msg });
    try {
      if (name === "read_file") {
        if (typeof input?.path !== "string" || !isAllowed(input.path)) return fail(`Path not allowed: ${input?.path}`);
        return { type: "tool_result", tool_use_id: id, content: await readFile(input.path) };
      }
      if (name === "propose_change") {
        const bad = (input?.files ?? []).find((f) => !isAllowed(f.path));
        if (bad) return fail(`Path not allowed: ${bad.path}`);
        proposal = { message: input.message, files: input.files };
        return { type: "tool_result", tool_use_id: id, content: "Proposal saved for owner review." };
      }
      return fail(`Unknown tool: ${name}`);
    } catch (err) {
      return fail(`Tool failed: ${err.message}`);
    }
  }
}
