// The console after GET /api/console/agents answered 200: header, nav, banners, the hash router, the idle and 12-hour limits,
// and the keyboard offset for the composer and the decision bar (agent-console.md section 8, auth.md 11.8).
import { h, clear, icon, logo, vh, clock, focusTitle } from "./dom.mjs";
import { ss, EMAIL_KEY, hasDraft, primaryMethod, currentRoute } from "./session.mjs";
import { renderAgents, agentByName } from "./agents.mjs";
import { chatFor } from "./chat.mjs";
import { renderProposals, renderReview } from "./proposals.mjs";
import { sheet } from "./sheet.mjs";

export const IDLE_LIMIT = 30 * 60_000, IDLE_WARN = 25 * 60_000;
export const SESSION_LIMIT = 12 * 3600_000, SESSION_WARN = 15 * 60_000;

export async function startConsole({ auth, api, agentsPayload, signOutTo }) {
  const main = document.getElementById("main");
  const email = (await auth.getEmail()) || ss.get(EMAIL_KEY) || "";
  if (email) ss.set(EMAIL_KEY, email);

  // ---------- chrome ----------
  const count = h("span.c-nav__count", { hidden: true, "aria-hidden": "true" });
  // Name from content, "Proposals (2)": one visually hidden text node "(2)" for assistive tech, and the
  // visible badge hidden from it. (Separate hidden "(" and ")" elements came out as "Proposals ( 2 )",
  // and an aria-label would not match the visible text.)
  const countSr = vh("");
  const countWrap = h("span", { hidden: true }, countSr, count);
  const navAgents = h("a", { href: "#/agents" }, "Agents");
  const navProposals = h("a", { href: "#/proposals" }, "Proposals", countWrap);
  const logout = h("button.btn.btn--quiet.btn--auto", { type: "button" }, "Log out");
  const header = h("header.c-header", { "data-console-chrome": "" },
    h("div.c-header__inner",
      h("a.brand", { href: "#/agents" }, logo(), h("span.brand__name", "Hearthlist"), h("span.brand__tag", "· Console")),
      logout),
    h("p.c-account", "Logged in as ", h("span.c-account__email", email)),
    h("nav.c-nav", { "aria-label": "Console" }, navAgents, navProposals));
  const banners = h("div.banners", { "data-console-chrome": "" });
  const bOffline = h("div", { role: "status", "aria-live": "polite" });
  const bSession = h("div", { role: "status", "aria-live": "polite" });
  banners.append(bOffline, bSession);
  const announcer = h("p.visually-hidden", { role: "status", "aria-live": "polite", "data-console-chrome": "" });
  main.before(header, banners);
  document.body.append(announcer);
  clear(main);
  main.className = "c-main";
  main.removeAttribute("aria-busy");

  let annTimer;
  const announce = (text) => { clearTimeout(annTimer); announcer.textContent = ""; annTimer = setTimeout(() => { announcer.textContent = text; }, 60); };

  // ---------- pending count in the nav ----------
  let pending = 0;
  const setCount = (n) => {
    pending = n;
    count.textContent = String(n);
    count.hidden = countWrap.hidden = !(n > 0);
    countSr.textContent = `(${n})`;
  };
  async function refreshCount() {
    const r = await api.proposals();
    if (r.ok) setCount((r.json?.proposals ?? []).filter((p) => p.status === "pending").length);
    return r;
  }

  // ---------- log out ----------
  logout.addEventListener("click", async () => {
    if (hasDraft()) {
      const ok = await sheet({ title: "You have an unsent message", body: "Log out and lose it?", confirm: "Log out and discard", destructive: true });
      if (!ok) return;
    }
    signOutTo("out", { keepDrafts: false });
  });

  // ---------- offline ----------
  const offlineBanner = () => {
    clear(bOffline);
    if (!navigator.onLine) bOffline.append(h("div.banner.banner--offline", icon("wifi"), h("div.banner__body", h("span", "You're offline. Connect to carry on."))));
  };
  window.addEventListener("offline", offlineBanner);
  window.addEventListener("online", () => { offlineBanner(); announce("You're back online."); });
  offlineBanner();

  // ---------- idle (30 min) and session (12 h) limits: compared against times, so a sleeping laptop signs out on wake ----------
  let lastActivity = Date.now(), warned = { idle: false, limit: false, minute: false };
  const touch = () => { lastActivity = Date.now(); if (warned.idle) { warned.idle = false; renderSessionBanner(); } };
  for (const ev of ["pointerdown", "keydown", "scroll", "focusin"]) window.addEventListener(ev, touch, { passive: true, capture: true });
  const signedInAt = (primaryMethod((await auth.getAccessToken()) ?? "").at ?? Math.floor(Date.now() / 1000)) * 1000;
  const endsAt = signedInAt + SESSION_LIMIT;

  function renderSessionBanner() {
    clear(bSession);
    if (warned.limit) {
      bSession.append(h("div.banner.banner--warning", icon("clock"), h("div.banner__body",
        h("span", `Your console session ends at ${clock(new Date(endsAt))}. Finish what you're doing, then log in again.`),
        h("button.btn.btn--secondary.btn--sm.btn--auto", { type: "button", onclick: () => signOutTo(null) }, "Log in again now"))));
    }
    if (warned.idle) {
      bSession.append(h("div.banner.banner--warning", icon("clock"), h("div.banner__body",
        h("span", "You'll be logged out in 5 minutes because nothing has happened for a while."),
        h("button.btn.btn--secondary.btn--sm.btn--auto", { type: "button", onclick: touch }, "Stay logged in"))));
    }
  }
  function tick() {
    const now = Date.now();
    if (now - lastActivity >= IDLE_LIMIT) return signOutTo("idle");
    if (now >= endsAt) return signOutTo("limit");
    const idleWarn = now - lastActivity >= IDLE_WARN, limitWarn = now >= endsAt - SESSION_WARN;
    if (idleWarn !== warned.idle || limitWarn !== warned.limit) { warned.idle = idleWarn; warned.limit = limitWarn; renderSessionBanner(); }
    if (!warned.minute && now >= endsAt - 60_000) { warned.minute = true; announce("Your session ends in 1 minute."); }
    return undefined;
  }
  setInterval(tick, 15_000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) tick(); });

  // ---------- on-screen keyboard offset for the composer and the decision bar ----------
  const vv = window.visualViewport;
  if (vv) {
    const kb = () => document.documentElement.style.setProperty("--kb", `${Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop))}px`);
    vv.addEventListener("resize", kb);
    vv.addEventListener("scroll", kb);
    kb();
  }

  // ---------- router ----------
  const wide = window.matchMedia("(min-width: 768px)");
  const ctx = { auth, api, main, announce, refreshCount, setCount, getAgents: () => agentsPayload, setAgents: (p) => { agentsPayload = p; }, signOutTo, go: (hash) => { window.location.hash = hash; } };

  function navCurrent(which) {
    for (const [a, key] of [[navAgents, "agents"], [navProposals, "proposals"]]) {
      if (key === which) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    }
  }

  async function render() {
    const hash = window.location.hash.replace(/^#/, "") || "/agents";
    const parts = hash.split("/").filter(Boolean).map((s) => { try { return decodeURIComponent(s); } catch { return ""; } });
    clear(main);
    main.className = "c-main";
    if (parts[0] === "agents" && parts.length === 1) { navCurrent("agents"); return renderAgents(ctx); }
    if (parts[0] === "agents" && parts.length === 2) {
      navCurrent("agents");
      const agent = agentByName(agentsPayload, parts[1]);
      if (!agent) return notFound("That agent isn't here", "It may have been renamed or removed.", "Back to Agents");
      const chat = chatFor(agent, ctx);
      if (wide.matches) {
        main.append(h("div.split", h("nav.split__list", { "aria-label": "Agents" }, renderAgents(ctx, { compact: true, active: agent.name })), h("div.split__detail", chat.el)));
      } else main.append(chat.el);
      return chat.shown();
    }
    if (parts[0] === "proposals" && parts.length === 1) { navCurrent("proposals"); return renderProposals(ctx); }
    if (parts[0] === "proposals" && parts.length === 2) { navCurrent("proposals"); main.classList.add("c-main--narrow"); return renderReview(ctx, parts[1]); }
    navCurrent(null);
    return notFound("That isn't here", "It may have been removed, or the link is old.", "Go to Agents");
  }

  function notFound(title, text, label) {
    main.append(h("section.card.empty",
      h("h1.empty__title", { tabindex: "-1" }, title),
      h("p.empty__text", text),
      h("button.btn.btn--primary", { type: "button", onclick: () => { window.location.hash = label === "Back to Proposals" ? "#/proposals" : "#/agents"; } }, label)));
    focusTitle(title, main);
  }
  ctx.notFound = notFound;

  window.addEventListener("hashchange", render);
  wide.addEventListener("change", () => { if (/^#\/agents\/./.test(window.location.hash)) render(); });
  refreshCount();
  await render();
  return { currentRoute };
}
