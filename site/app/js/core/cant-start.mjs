// N1 "Hearthlist can't start" (flow spec app-shell.md section 4). Shown when GET /api/public-config fails; never a blank page.
// No tab bar, no nav bar, no log in or log out. Never shows the server's text, a URL or a variable name.
import { h, icon, announce } from "./dom.mjs";
import { resolveConfig } from "./config.mjs";

const COPY = {
  offline: ["You're offline", "Hearthlist needs a connection to start. Connect and try again."],
  no_answer: ["Hearthlist can't start right now", "We couldn't reach Hearthlist. Check your connection, then try again."],
  bad_answer: ["Hearthlist can't start right now", "Something isn't ready on our side. Nothing you did caused it."],
};

export function showCantStart(err) {
  const kind = COPY[err?.kind] ? err.kind : "bad_answer";
  // An unanswered request while the phone says it is online keeps its own wording; offline has the offline one.
  const [title, body] = COPY[kind];
  document.title = "Hearthlist can't start – Hearthlist";
  document.body.className = "app-shell";
  const status = h("p", { class: "auth__lede", role: "status" });
  const lede = h("p", { class: "auth__lede", text: body });
  const retry = h("button", { type: "button", class: "btn btn--primary", text: "Try again" });
  const heading = h("h1", { class: "auth__title", tabindex: "-1", text: title });
  const code = err?.status ? String(err.status) : "no answer";

  retry.addEventListener("click", async () => {
    if (retry.getAttribute("aria-busy") === "true") return;
    retry.setAttribute("aria-busy", "true");
    status.textContent = "Getting Hearthlist ready…";
    const slow = setTimeout(() => { status.textContent = "Getting Hearthlist ready… This is taking longer than usual."; }, 10000);
    try { await resolveConfig(); location.reload(); }
    catch (e) { clearTimeout(slow); showCantStart(e); }
  });

  const main = h("main", { id: "main", class: "auth screen" },
    h("div", { class: "auth__card" },
      h("div", { class: "auth__header" },
        h("div", { class: "brand" }, h("img", { class: "brand__mark", src: "/app/icons/mark.svg", alt: "", width: "32", height: "32" }), h("span", { class: "brand__name", text: "Hearthlist" })),
        h("div", { role: "alert" }, heading),
        lede, status),
      retry,
      h("details", {},
        h("summary", { class: "link link--block" }, "Details ", icon("chevron-right")),
        h("p", { class: "field__hint", text: "Couldn't load the app's settings." }),
        h("p", { class: "field__hint", text: `Code: ${code}` })),
      h("p", { class: "auth__alt" }, "Setting this up yourself? ", h("a", { class: "link", href: "/guide/", text: "Open the setup guide." }))),
    h("p", { class: "auth__help", text: "Need help? Email [HELP EMAIL]" }));
  document.body.replaceChildren(main);
  heading.focus({ preventScroll: true });
  announce("");
}
