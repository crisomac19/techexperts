// Clipboard and the share sheet, kept in one place so a Capacitor version could replace them (pwa-platform: platform code in js/lib).
export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}
export const canShare = () => typeof navigator.share === "function";
/** @returns {Promise<boolean>} false only for a real failure; a cancelled share sheet is not an error. */
export async function shareLink({ title, text, url }) {
  try { await navigator.share({ title, text, url }); return true; } catch (e) { return e?.name === "AbortError"; }
}
