// G2 Invite someone: makes one invite (ADR 0005 section 5) and shows the link and the code once. No email is sent.
import { h, icon, announce } from "../core/dom.mjs";
import { makeSheet } from "./sheet.mjs";
import { explain } from "./report.mjs";
import { copyText, canShare, shareLink } from "../lib/share.mjs";
import { createInvite } from "../lib/board-data.mjs";
import { formatCode } from "../lib/board-model.mjs";
import { blockedWrite } from "../lib/guard.mjs";

const inviteUrl = (code) => `${location.origin}/app/join/#code=${encodeURIComponent(code)}`;

export function openInvite({ sb, household, opener, onMade }) {
  if (blockedWrite("invite")) return null;
  const s = makeSheet({ title: "Invite someone", cancel: "Close", opener });
  const status = h("p", { class: "field__hint", role: "status", "aria-live": "polite" });
  const content = h("div", { class: "stack" }, h("p", { text: "Making your invite…", "aria-busy": "true" }));
  s.body.append(content, status);
  s.open();

  async function make() {
    content.replaceChildren(h("p", { text: "Making your invite…", "aria-busy": "true" }));
    let inv;
    try { inv = await createInvite(sb, household.household_id); } catch (err) {
      const where = err.code === "limit_reached" ? "invite" : "";
      const text = err.code === "not_allowed" || err.code === "bad_state" ? "This household is full, so it can't take anyone else yet." : explain(err, { where }) ?? "";
      const retry = h("button", { type: "button", class: "btn btn--secondary", text: "Try again" }); retry.addEventListener("click", make);
      content.replaceChildren(h("p", { role: "alert", text: err.code === "request_failed" || err.code === "network_error" ? "Couldn't make an invite. Check your connection and try again." : text }), err.code === "limit_reached" || err.code === "household_full" ? null : retry);
      return;
    }
    const code = formatCode(inv.code), url = inviteUrl(code);
    const copyBtn = (label, text, done) => {
      const b = h("button", { type: "button", class: "btn btn--secondary", text: label }, );
      b.prepend(icon("clipboard-document"));
      b.addEventListener("click", async () => {
        const ok = await copyText(text);
        status.textContent = ""; setTimeout(() => { status.textContent = ok ? done : "Couldn't copy. Press and hold the link to copy it."; }, 50);
      });
      return b;
    };
    const buttons = [copyBtn("Copy link", url, "Link copied."), copyBtn("Copy code", code, "Code copied.")];
    if (canShare()) {
      const sh = h("button", { type: "button", class: "btn btn--primary", text: "Share…" }); sh.prepend(icon("arrow-up-on-square"));
      sh.addEventListener("click", () => shareLink({ title: "Join on Hearthlist", text: `Join our household on Hearthlist. Open the link, or use this code: ${code}`, url }));
      buttons.unshift(sh);
    }
    content.replaceChildren(
      h("p", { text: "Send this link, or share the code. It works for 7 days and for one person." }),
      h("p", { class: "field__label", text: "Link" }), h("p", { class: "invite__link", text: url }),
      h("p", { class: "field__label", text: "Code" }), h("p", { class: "invite__code", text: code }),
      h("div", { class: "invite__actions" }, buttons),
      h("p", { class: "invite__meta", text: "For safety, the code is only shown now. Need it again? Make a new invite." }),
      h("p", { class: "invite__meta", text: "Anyone with this link or code can join. Send it only to the person you mean." }),
      h("p", { class: "invite__meta", text: "Making a new invite stops the old one working. Hearthlist doesn't send email for you. Share it any way you like: text, chat or in person." }));
    announce("Invite ready.");
    onMade?.();
  }
  make();
  return s;
}
