// Turns a DataError into words (flow spec 12.11), and handles the three errors that change the page rather than a message.
import { errorText, UPDATING_BANNER } from "../lib/copy.mjs";
import { setUpdating } from "../lib/guard.mjs";
import { setFlash } from "../core/flash.mjs";
import { loginUrl } from "../core/session.mjs";
import { bannerEl } from "../core/banner.mjs";

/** Returns the sentence to show, or null when the page is already leaving (session ended: S8). */
export function explain(err, opts = {}) {
  const code = err?.code ?? "request_failed";
  if (code === "not_authenticated") { setFlash("expired"); location.replace(loginUrl(location.pathname + location.search)); return null; }
  if (code === "not_deployed") { setUpdating(true); return UPDATING_BANNER; }
  return errorText(code, opts);
}
export const isUpdating = (err) => err?.code === "not_deployed";

/** Puts a message in a role="alert" slot as an error banner (the slot announces it once). */
export function showAlert(slot, text) {
  if (!slot || text == null) return;
  const b = bannerEl("error", text); b.removeAttribute("role");
  slot.replaceChildren(b);
}
