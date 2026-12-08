// Agent `model:` field -> API model ID (docs/04-agent-console.md section 3; block F; ADR 0003 section 1).
export const DEFAULT_MODEL = "claude-opus-5-5";
export const MODEL_ALIASES = Object.freeze({
  opus: "claude-opus-5-5",
  sonnet: "claude-sonnet-5-5",
  haiku: "claude-haiku-5-5",
  fable: "claude-fable-5-2",
});
const FULL_ID = /^claude-[a-z0-9-]{3,60}$/;

// Returns { id, alias }: alias is the value as written, or "default" for inherit/missing.
export function mapModel(value) {
  if (value === undefined || value === null || value === "" || value === "inherit") return { id: DEFAULT_MODEL, alias: "default" };
  const v = String(value).trim();
  if (Object.hasOwn(MODEL_ALIASES, v)) return { id: MODEL_ALIASES[v], alias: v };
  if (FULL_ID.test(v)) return { id: v, alias: v };
  return { id: DEFAULT_MODEL, alias: "default" }; // unknown text never reaches the API as a model name
}

export const EFFORT_LEVELS = Object.freeze(["low", "medium", "high", "xhigh", "max"]);
export const mapEffort = (v) => (typeof v === "string" && EFFORT_LEVELS.includes(v.trim()) ? v.trim() : undefined);
