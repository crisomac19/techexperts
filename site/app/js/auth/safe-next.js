// Post-login destination: a plain path under /app/ only (A36, T-OAUTH-1). No scheme, no //, no backslash, no control character, no encoded slash.
export const DEFAULT_NEXT = "/app/";
export function safeNext(value, prefix = DEFAULT_NEXT) {
  if (typeof value !== "string" || !value.startsWith(prefix)) return prefix;
  if (value.includes("//") || value.includes("\\") || /[\u0000-\u001f\u007f]/.test(value)) return prefix;
  if (/%(2f|5c|0[0-9a-f]|7f)/i.test(value)) return prefix;
  if (/%2e/i.test(value) || value.split(/[?#]/)[0].split("/").some((s) => s === "." || s === "..")) return prefix; // dot segments
  return value;
}
