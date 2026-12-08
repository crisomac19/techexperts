// Action sheets (Reject, New chat, unsent message on Log out) as a modal <dialog>: bottom sheet on phones, centred from 640 px.
// Escape means Cancel. Focus returns to the control that opened it. Resolves true only for the confirm button.
import { h, uid } from "./dom.mjs";

export function sheet({ title, body, confirm, cancel = "Cancel", destructive = false }) {
  const opener = document.activeElement;
  const tid = uid("sheet-title"), bid = uid("sheet-body");
  return new Promise((resolve) => {
    let result = false;
    const ok = h(`button.btn.${destructive ? "btn--destructive" : "btn--primary"}`, { type: "button" }, confirm);
    const no = h("button.btn.btn--secondary", { type: "button" }, cancel);
    const dlg = h("dialog.sheet", { "aria-labelledby": tid, "aria-describedby": bid },
      h("div.sheet__handle", { "aria-hidden": "true" }),
      h("h2.sheet__title", { id: tid }, title),
      h("p.sheet__body", { id: bid }, body),
      h("div.sheet__actions.sheet__actions--row", no, ok));
    ok.addEventListener("click", () => { result = true; dlg.close(); });
    no.addEventListener("click", () => dlg.close());
    dlg.addEventListener("close", () => {
      dlg.remove();
      if (opener && opener.isConnected && typeof opener.focus === "function") opener.focus();
      resolve(result);
    });
    document.body.append(dlg);
    dlg.showModal();
    no.focus();
  });
}
