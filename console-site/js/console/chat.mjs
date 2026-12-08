// A2 Chat with one agent (agent-console.md section 5). Reads the NDJSON stream of POST /api/console/chat and, after a
// `handoff`, follows the background run by polling GET /api/console/jobs/:id every 3 s (docs/api/console.md sections 3 and 4).
// Chats live in this page's memory only ("Chats aren't saved"); the unsent draft is kept in this tab's sessionStorage (Q16).
import { h, clear, icon, spinner, disclosure, focusTitle, uid, plural, clock, trackHeight } from "./dom.mjs";
import { ndjson, splitCodeBlocks, toHistory, TERMINAL } from "./stream.mjs";
import { ss, DRAFT_PREFIX, JOB_PREFIX } from "./session.mjs";
import { personaOf } from "./agents.mjs";
import { sheet } from "./sheet.mjs";
import { parseCanonical, fileView } from "./diff.mjs";

export const POLL_MS = 3000;
export const RUN_START_LIMIT_MS = 10_000; // Iris P5-2: the 202 comes before the guard, so a run that never starts must not be waited on forever
const views = new Map();

const STARTERS = ["What are you responsible for?", "What would you check before the next release?", "Summarise what changed in docs/ recently."];

export function chatFor(agent, ctx) {
  if (!views.has(agent.name)) views.set(agent.name, createChat(agent, ctx));
  return views.get(agent.name);
}

function createChat(agent, ctx) {
  const p = personaOf(agent);
  const draftKey = DRAFT_PREFIX + agent.name, jobKey = JOB_PREFIX + agent.name;
  const turns = [];
  let streaming = false, running = false, controller = null;

  // ---------- layout ----------
  const log = h("div.chat__log", { role: "region", "aria-label": `Conversation with ${p}` });
  const jump = h("button.btn.btn--secondary.jump-latest", { type: "button", hidden: true, onclick: () => { toBottom(); jump.hidden = true; } }, "Jump to latest");
  const status = h("p.visually-hidden", { role: "status", "aria-live": "polite" });
  const boxId = uid("composer");
  const box = h("textarea.composer__input", { id: boxId, name: "message", rows: "3", autocomplete: "off", "aria-describedby": `${boxId}-note ${boxId}-error` });
  const sendBtn = h("button.btn.btn--primary.composer__send", { type: "submit" }, "Send");
  const err = h("div.composer__error", { id: `${boxId}-error`, role: "alert" });
  const composer = h("form.composer", { method: "post", novalidate: true },
    h("label.field__label", { for: boxId }, `Message to ${p}`),
    h("div.composer__row", box, sendBtn),
    err,
    h("p.composer__note", { id: `${boxId}-note` }, "Nothing changes until you approve."));
  const newChat = h("button.btn.btn--secondary.btn--sm.btn--auto", { type: "button" }, "New chat");
  const el = h("section.chat",
    h("div.chat__head",
      h("a.back-link", { href: "#/agents" }, icon("chevronLeft"), "Agents"),
      h("h1.page-title", { tabindex: "-1" }, `Chat with ${p}`),
      h("p.small.muted.mono", agent.model),
      h("p.small", "Chats aren't saved. Reloading clears them."),
      newChat),
    log, jump, status, composer);

  trackHeight(composer, "--composer-h", { reattaches: true }); // this chat view is cached and shown again later
  box.value = ss.get(draftKey) ?? "";
  const grow = () => { box.style.height = "auto"; box.style.height = `${Math.min(box.scrollHeight + 2, 156)}px`; };
  box.addEventListener("input", () => { ss.set(draftKey, box.value); setError(""); grow(); });
  box.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); composer.requestSubmit(); } });
  composer.addEventListener("submit", (e) => { e.preventDefault(); if (streaming) stop(); else send(box.value); });
  newChat.addEventListener("click", startNewChat);

  const say = (text) => { status.textContent = ""; setTimeout(() => { status.textContent = text; }, 60); };
  function setError(text) { clear(err); if (text) err.append(icon("errorCircle"), h("span", text)); }
  function setMode(stopMode) {
    sendBtn.dataset.mode = stopMode ? "stop" : "send";
    sendBtn.textContent = stopMode ? "Stop" : "Send";
    if (stopMode) sendBtn.setAttribute("aria-label", "Stop"); else sendBtn.removeAttribute("aria-label");
  }
  setMode(false);

  // ---------- scrolling ----------
  const atBottom = () => window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 80;
  const toBottom = () => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "auto" });
  function follow(wasAtBottom) { if (wasAtBottom) toBottom(); else jump.hidden = false; }

  // ---------- empty state ----------
  function emptyState() {
    clear(log);
    log.append(h("div.card",
      h("p", `Ask ${p} to look at something, or to propose a change. Nothing changes on the site until you approve it.`),
      h("div.starters", STARTERS.map((t) => h("button.btn.btn--secondary", { type: "button", onclick: () => { box.value = t; ss.set(draftKey, t); grow(); box.focus(); } }, t)))));
  }
  emptyState();

  // ---------- messages ----------
  function userMsg(text) {
    if (!turns.length || log.querySelector(".starters")) clear(log);
    log.append(h("div.msg.msg--user", h("p.msg__who", "You"), h("div.msg__body", text)));
  }
  function agentMsg() {
    const body = h("div.msg__body");
    const tools = h("div.tool-lines");
    const extras = h("div");
    const note = h("p.stream-note", spinner(), `${p} is writing…`);
    const m = h("div.msg.msg--agent", h("p.msg__who", p), tools, body, note, extras);
    log.append(m);
    let text = "", toolItems = [], textAtTool = 0, gap = false;
    return {
      m, extras,
      get text() { return text; },
      append(t) {
        const b = atBottom();
        if (gap && text && !text.endsWith("\n")) text += "\n\n"; // a new round after a tool call starts a new paragraph
        gap = false;
        text += t; body.textContent = text; follow(b);
      },
      dropSinceTool() { text = text.slice(0, textAtTool); body.textContent = text; }, // handoff { aborted }: that round is streamed again
      tool(line) {
        textAtTool = text.length;
        gap = true;
        toolItems.push(line);
        clear(tools);
        if (toolItems.length >= 3) tools.append(disclosure({ id: uid("tools"), label: `Looked at ${plural(toolItems.length, "file")}`, panel: h("div.tool-lines", toolItems) }));
        else tools.append(...toolItems);
      },
      finish() {
        note.remove();
        clear(body);
        for (const part of splitCodeBlocks(text)) body.append(part.type === "code" ? h("pre.code-block", h("code", part.text)) : document.createTextNode(part.text));
        if (!text) body.hidden = true;
      },
      end(kind, message, actions = []) {
        note.remove();
        extras.append(h("div.stream-end", icon(kind === "error" ? "errorCircle" : "info"), h("div", h("p", message), actions.length ? h("div.stream-actions", actions) : null)));
      },
    };
  }
  const toolLine = (ev) => {
    if (ev.type === "refused") return h("p.tool-line.tool-line--refused", icon("noSymbol"), h("span", `A proposal was refused: ${ev.reason ?? "it breaks a safety rule"}.`));
    const path = String(ev.path ?? "");
    if (ev.ok === false) return h("p.tool-line", icon("noSymbol"), h("span", `Couldn't ${ev.name === "list_files" ? "look in" : "read"} ${path}${ev.reason ? `: ${ev.reason}` : ""}`));
    return ev.name === "list_files" ? h("p.tool-line", icon("folder"), h("span", `Looked in ${path.replace(/\/?$/, "/")}`)) : h("p.tool-line", icon("document"), h("span", `Read ${path}`));
  };

  function proposalCard(ev, into) {
    const n = Number(ev.files) || (ev.paths ?? []).length || 1;
    const stat = h("span", plural(n, "file"));
    const btn = h("button.btn.btn--primary", { type: "button", onclick: () => ctx.go(`#/proposals/${encodeURIComponent(ev.id)}`) }, "Review proposal");
    into.append(h("div.proposal-card", h("p.proposal-card__kicker", "Proposal ready"), h("p.proposal-card__title", ev.title ?? ""), h("p.small", stat), btn));
    ctx.api.proposal(ev.id).then((r) => {
      if (!r.ok) return;
      try {
        let a = 0, d = 0;
        for (const f of parseCanonical(r.json.canonical).files) { const v = fileView(f); a += v.added; d += v.removed; }
        stat.append(" · ", h("span.diffstat", h("span.diffstat__add", `+${a}`), " ", h("span.diffstat__del", `-${d}`)), h("span.visually-hidden", ` (${a} lines added, ${d} removed)`));
      } catch { /* the counts are a nicety; the review page checks everything */ }
    });
    ctx.refreshCount();
  }

  // ---------- sending ----------
  async function send(raw, { bubble = true } = {}) {
    const text = String(raw ?? "");
    if (running) return setError(`${p} is still working. Wait for it to finish, or stop watching.`);
    if (!text.trim()) { setError("Write a message first."); return box.focus(); }
    if (!navigator.onLine) return setError("You're offline. Connect to carry on.");
    setError("");
    if (bubble) { userMsg(text); box.value = ""; ss.del(draftKey); grow(); }
    turns.push({ role: "user", content: text });
    const msg = agentMsg();
    toBottom();
    streaming = true;
    setMode(true);
    sendBtn.focus();
    say(`${p} is writing.`);
    controller = new AbortController();
    let terminal = null, proposed = false;
    const retry = () => { msg.m.remove(); send(text, { bubble: false }); };
    const failWith = (message, { again = true, restore = false } = {}) => {
      turns.pop();
      if (restore && !box.value) { box.value = text; ss.set(draftKey, text); }
      msg.finish();
      msg.end("error", message, again ? [h("button.btn.btn--secondary.btn--sm.btn--auto", { type: "button", onclick: retry }, "Try again")] : []);
    };
    try {
      const r = await ctx.api.chat(agent.name, toHistory(turns), controller.signal);
      if (r.aborted) throw Object.assign(new Error("stopped"), { name: "AbortError" });
      if (!r.ok) {
        if (r.denied) { turns.pop(); return undefined; }
        if (r.offline || r.network) return failWith(r.offline ? "You're offline. Connect to carry on." : "The connection dropped. The reply above is unfinished.");
        if (r.status === 429) { failWith("That's a lot of messages in a minute. Wait a moment, then send again.", { again: false, restore: true }); return undefined; }
        if (r.status === 404) return failWith("That agent isn't here. It may have been renamed or removed.", { again: false });
        return failWith("Couldn't get a reply. Nothing was changed. Try again in a moment.");
      }
      for await (const ev of ndjson(r.res.body)) {
        if (ev.type === "text" && typeof ev.text === "string") msg.append(ev.text);
        else if (ev.type === "tool" || ev.type === "refused") msg.tool(toolLine(ev));
        else if (ev.type === "proposal") { proposed = true; proposalCard(ev, msg.extras); }
        if (TERMINAL.has(ev.type)) { terminal = ev; break; }
      }
      if (!terminal) return failWith("The connection dropped. The reply above is unfinished.");
      if (terminal.type === "error") {
        const c = terminal.code;
        if (c === "busy") return failWith(`${p} is busy. Try again in a few seconds.`);
        if (c === "spend_limit") return failWith("The monthly Claude spend limit may have been reached. Check the Claude Console.", { again: false, restore: true });
        return failWith("Couldn't get a reply. Nothing was changed. Try again in a moment.");
      }
      if (terminal.type === "handoff") {
        if (terminal.aborted) msg.dropSinceTool();
        turns.push({ role: "assistant", content: msg.text || "(continuing in the background)" });
        msg.finish();
        return startRun({ resumeFrom: terminal.resumeFrom }, msg);
      }
      const reason = terminal.stopReason;
      msg.finish();
      if (reason === "refusal") {
        turns.pop();
        if (!box.value) { box.value = text; ss.set(draftKey, text); }
        msg.end("info", `${p} didn't answer that one. Try asking it a different way.`);
      } else {
        turns.push({ role: "assistant", content: msg.text });
        if (reason === "max_tokens") msg.end("info", "This reply was cut short.", [continueBtn()]);
        else if (reason === "max_rounds" || reason === "pause_turn") msg.end("info", `${p} used its steps for this turn. Continue to let it carry on.`, [continueBtn()]);
      }
      say(`${p} replied.${proposed ? ` ${p} sent a proposal.` : ""}`);
      return undefined;
    } catch (e) {
      if (e?.name === "AbortError" || controller?.signal.aborted) {
        turns.push({ role: "assistant", content: msg.text || "(stopped before replying)" });
        msg.finish();
        msg.end("info", "Stopped. This reply is unfinished.", [continueBtn(), h("button.btn.btn--secondary.btn--sm.btn--auto", { type: "button", onclick: () => box.focus() }, "Ask something else")]);
        say("Stopped.");
        return undefined;
      }
      return failWith("The connection dropped. The reply above is unfinished.");
    } finally {
      streaming = false;
      controller = null;
      setMode(false);
      if (document.activeElement === sendBtn || document.activeElement === document.body) box.focus({ preventScroll: true });
    }
  }
  const continueBtn = () => h("button.btn.btn--secondary.btn--sm.btn--auto", { type: "button", onclick: () => send("Please continue.") }, "Continue");
  function stop() { controller?.abort(); }

  // ---------- the long run: POST /run, then poll every 3 s ----------
  async function startRun(body, msg, { picked = false } = {}) {
    running = true;
    const jobId = body.jobId ?? crypto.randomUUID();
    const started = body.startedAt ?? Date.now();
    const steps = h("ul.run-card__steps", { role: "list" });
    const lead = h("p", "Still working. This can take a few minutes. You can leave this page open, or come back later.");
    const after = h("div");
    const stopWatching = h("button.btn.btn--secondary.btn--sm.btn--auto", { type: "button" }, "Stop watching");
    const cardEl = h("div.run-card", lead, steps, h("p.run-card__time", `Started ${clock(new Date(started))}`), stopWatching, after);
    const holder = msg?.extras ?? log;
    if (!msg) log.append(h("div.msg.msg--agent", h("p.msg__who", p), cardEl)); else holder.append(cardEl);
    say(picked ? "Picked up where it left off." : `${p} is working on it.`);
    let cursor = body.after ?? -1, sawStart = false, stopped = false, text = "", proposed = false;
    const reply = h("div.msg__body", { hidden: true });
    cardEl.before(reply);
    const save = () => ss.set(jobKey, JSON.stringify({ jobId, startedAt: started, after: cursor, resumeFrom: body.resumeFrom ?? null }));
    const done = () => { running = false; ss.del(jobKey); };
    const fail = (message, again) => {
      done();
      cardEl.classList.add("run-card--error");
      clear(cardEl).append(h("p", message), again && body.resumeFrom ? h("button.btn.btn--secondary.btn--sm.btn--auto", { type: "button", onclick: () => { cardEl.remove(); startRun({ resumeFrom: body.resumeFrom }, msg); } }, "Try again") : null);
    };
    stopWatching.addEventListener("click", () => {
      stopped = true;
      done();
      stopWatching.remove();
      after.append(h("p.small", `${p} may still finish in the background. A proposal would show up under Proposals.`));
    });

    if (body.resumeFrom && body.after === undefined) {
      save();
      const r = await ctx.api.run({ jobId, resumeFrom: body.resumeFrom });
      if (!r.ok && r.status !== 202) { if (!r.denied) fail(`${p}'s run stopped. It couldn't be started. Nothing was changed.`, true); return; }
    }
    save();
    const postedAt = Date.now();
    while (!stopped) {
      await new Promise((res) => setTimeout(res, POLL_MS));
      if (stopped) return;
      const r = await ctx.api.job(jobId, cursor);
      if (!r.ok) {
        if (r.denied) return;
        if (r.offline || r.network) continue; // keep the card; try again on the next tick
        if (r.status === 410) { fail("This run's results are no longer kept. Send your message again to start a new run.", false); return; }
        fail(`${p}'s run stopped. It couldn't be followed. Nothing was changed.`, false);
        return;
      }
      for (const ev of r.json?.events ?? []) {
        const d = ev.data ?? {};
        sawStart = true; // any event means the guard let the run start
        if (ev.type === "start") continue;
        else if (ev.type === "text" && typeof d.text === "string") { text += d.text; }
        else if (ev.type === "progress") { if (d.step && d.step !== "working" && d.step !== "started") steps.append(h("li", String(d.step))); } // "working" is a heartbeat
        else if (ev.type === "tool" || ev.type === "refused") steps.append(h("li", toolLine({ type: ev.type, ...d })));
        else if (ev.type === "proposal") { proposed = true; proposalCard(d, holder); }
        else if (ev.type === "done") {
          if (d.resumable && d.resumeFrom) {
            done();
            clear(cardEl).append(steps, h("p", `${p} paused after 12 minutes of work. Nothing was changed. Pick up where it left off?`),
              h("button.btn.btn--secondary.btn--sm.btn--auto", { type: "button", onclick: () => { cardEl.remove(); startRun({ resumeFrom: d.resumeFrom }, msg); } }, "Continue"));
          } else {
            done();
            cardEl.remove();
            reply.hidden = false;
            for (const part of splitCodeBlocks(text)) reply.append(part.type === "code" ? h("pre.code-block", h("code", part.text)) : document.createTextNode(part.text));
            if (text) turns.push({ role: "assistant", content: text }); // merged into the handoff turn by toHistory
          }
          say(`${p} finished.${proposed ? ` ${p} sent a proposal.` : ""}`);
          return;
        } else if (ev.type === "error") {
          const why = d.code === "interrupted" ? "It was interrupted" : d.code === "busy" ? "Claude was busy" : d.code === "spend_limit" ? "The monthly Claude spend limit may have been reached" : "Something went wrong on the server";
          fail(`${p}'s run stopped. ${why}. Nothing was changed.`, d.code !== "spend_limit");
          return;
        }
      }
      cursor = Number.isInteger(r.json?.next) ? r.json.next : cursor;
      save();
      if (!sawStart && Date.now() - postedAt > RUN_START_LIMIT_MS) {
        fail("The run didn't start. Nothing was changed. Try again, and if it keeps failing, log in again.", true);
        ctx.api.agents(); // a 401, 403 or 404 here decides which screen comes next
        return;
      }
    }
  }

  // Same tab, back after leaving: keep following a run this tab started.
  try {
    const saved = JSON.parse(ss.get(jobKey) ?? "null");
    if (saved?.jobId) { clear(log); startRun({ jobId: saved.jobId, startedAt: saved.startedAt, after: saved.after, resumeFrom: saved.resumeFrom }, null, { picked: true }); }
  } catch { ss.del(jobKey); }

  async function startNewChat() {
    if (turns.length || log.querySelector(".msg")) {
      const ok = await sheet({ title: "Start a new chat?", body: "This clears the conversation on this screen. Chats aren't saved.", confirm: "Start new chat" });
      if (!ok) return;
    }
    controller?.abort();
    turns.length = 0;
    emptyState();
  }

  return {
    el,
    shown() { focusTitle(`Chat with ${p}`, el); grow(); },
  };
}
