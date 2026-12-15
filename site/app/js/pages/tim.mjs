// Ask Tim (docs/design/flows/ask-tim.md, docs/api/tim.md, ADR 0008). A pushed page: /app/tim/ (general) and /app/tim/?job=<uuid> (a job's chat).
// Chats live in this tab's sessionStorage only (hl.tim.v1.*); nothing is stored on the server and nothing goes to localStorage or IndexedDB.
// This page never loads the OneSignal SDK (core/push.mjs lists /app/tim/ as a no-SDK path) and nothing here reads or logs question text.
import { boot } from "../core/boot.mjs";
import { getAskTimEnabled } from "../core/config.mjs";
import { h, icon, enterScreen, announce, isOnline } from "../core/dom.mjs";
import { requireSession, watchSession, loginUrl, currentUserId } from "../core/session.mjs";
import { setFlash } from "../core/flash.mjs";
import { toast } from "../core/toast.mjs";
import { watchOffline } from "../lib/offline.mjs";
import { setUpdating } from "../lib/guard.mjs";
import { loadHousehold } from "../lib/context.mjs";
import { getJob, getPro } from "../lib/board-data.mjs";
import { readCache } from "../lib/board-cache.mjs";
import { categoryLabel } from "../lib/copy.mjs";
import { ACTIVE } from "../lib/board-model.mjs";
import { TM, statusFor } from "../lib/tim-copy.mjs";
import * as M from "../lib/tim-model.mjs";
import { askTim, TimHttpError } from "../lib/tim-api.mjs";
import { renderText, levelChip, emergencyCard, carefulCard, proCard, searchRow, noticeEl, youBubble, timHead, thinkingEl } from "../components/tim-parts.mjs";
import { loadErrorCard } from "../components/state-cards.mjs";
import { needsAPro } from "../components/job-actions.mjs";
import { openJobForm } from "../components/job-form.mjs";

const $ = (s) => document.querySelector(s);
const auth = await boot();
if (auth && (await requireSession(auth))) {
  watchSession(auth);
  const uid = await currentUserId(auth); // the owner stamped on every thread; checked again before every send
  const root = $("#tim-root"), statusEl = $("#tim-status");
  const say = (t) => { statusEl.textContent = ""; setTimeout(() => { statusEl.textContent = t; }, 50); };
  const toSession = () => { setFlash("expired"); location.replace(loginUrl(location.pathname + location.search)); };
  const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const touch = () => matchMedia("(any-pointer: coarse)").matches;
  const store = (() => { try { return window.sessionStorage; } catch { return { getItem: () => null, setItem() {}, removeItem() {} }; } })();
  const param = new URLSearchParams(location.search).get("job");
  const jobId = param && M.isJobId(param) ? param : null;

  if (!getAskTimEnabled()) {
    // T2: one calm page, tab bar shown.
    const C = TM["TM-58"];
    $("h1").textContent = C.title;
    root.removeAttribute("aria-busy");
    root.replaceChildren(h("p", { text: C.body }), h("a", { class: "btn btn--primary", href: "/app/", text: C.button }));
    enterScreen(C.title);
  } else await run();

  async function run() {
    document.body.className = "app-shell app-shell--tim";
    document.querySelector(".tabbar")?.remove();
    const S = { me: "", household: null, members: [], job: null, hasPro: false, thread: M.emptyThread(uid), checking: false, busy: false, ctl: null, notice: null, undo: null, paused: false };
    const backBtn = $("#back"), more = $("#navbar-more");
    // The label sits in a span (.navbar__back-text) so Sable's CSS can truncate it with an ellipsis; the full title stays in the accessible name.
    const setBack = (text, name) => { backBtn.replaceChildren(icon("chevron-left"), h("span", { class: "navbar__back-text", text })); if (name) backBtn.setAttribute("aria-label", name); };

    // ---------------------------------------------------------------- chrome: the composer
    const input = h("textarea", { class: "field__input tim-input", id: "tim-q", rows: 1, autocomplete: "off", autocapitalize: "sentences", enterkeyhint: touch() ? "enter" : "send", placeholder: TM["TM-20p"], "aria-label": TM["TM-20"], "aria-describedby": "tim-counter tim-err tim-why" });
    const counter = h("p", { class: "tim-counter", id: "tim-counter", hidden: true });
    const err = h("p", { class: "field__error", id: "tim-err" });
    const why = h("p", { class: "btn__why", id: "tim-why", hidden: true, text: TM["TM-51"] });
    const sendBtn = h("button", { type: "submit", class: "btn btn--primary tim-send" });
    const composer = h("form", { class: "tim-composer", "aria-label": "Ask Tim", novalidate: true },
      h("div", { class: "tim-composer__inner" }, h("div", { class: "tim-composer__row" }, h("div", { class: "tim-field" }, input, counter), sendBtn), err, why, h("p", { class: "tim-disclaimer", text: TM["TM-22"] })));
    document.body.append(composer);
    const setSendFace = (stop) => { sendBtn.replaceChildren(icon(stop ? "stop" : "arrow-up"), stop ? TM["TM-21"][1] : TM["TM-21"][0]); sendBtn.classList.toggle("btn--primary", !stop); sendBtn.classList.toggle("btn--secondary", stop); sendBtn.dataset.mode = stop ? "stop" : "send"; };
    setSendFace(false);

    function syncSend() {
      const q = M.checkQuestion(input.value), c = M.counterText(input.value), online = isOnline();
      counter.hidden = !c.text; counter.dataset.over = String(c.over);
      counter.replaceChildren(...(c.over ? [icon("exclamation-circle")] : []), c.text);
      err.replaceChildren(...(c.over ? [icon("exclamation-circle"), h("span", { text: TM["TM-24"] })] : []));
      input.closest(".field")?.classList.toggle("field--invalid", c.over);
      input.toggleAttribute("aria-invalid", c.over);
      const stopping = sendBtn.dataset.mode === "stop";
      const dim = !stopping && (!q.ok || !online);
      sendBtn.toggleAttribute("aria-disabled", dim); if (dim) sendBtn.setAttribute("aria-disabled", "true");
      sendBtn.toggleAttribute("data-offline", !stopping && !online);
      why.hidden = stopping || online;
      autosize();
    }
    // The two custom properties Sable's tim.css reads, and the field-height fallback, go in through one constructed stylesheet:
    // no style attribute and no element.style write (the main-site CSP and tests/security/v2-static.test.mjs forbid both).
    const vars = { kb: 0, composerH: null, inputH: null };
    const sheet = "adoptedStyleSheets" in document && typeof CSSStyleSheet === "function" ? new CSSStyleSheet() : null;
    if (sheet) document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    const paint = () => sheet?.replaceSync(`:root{--tim-kb:${vars.kb}px;${vars.composerH ? `--tim-composer-h:${vars.composerH}px;` : ""}}${vars.inputH ? `#tim-q{height:${vars.inputH}px}` : ""}`);
    // field-sizing: content where it exists; a small script fallback elsewhere
    const autosize = () => {
      if (CSS.supports?.("field-sizing", "content")) return;
      vars.inputH = null; paint(); vars.inputH = Math.min(input.scrollHeight, 4 * 24 + 24); paint();
    };
    // Everything syncSend reads (input, counter, err, why, sendBtn, vars, paint) exists above this line, so the offline callback can fire at once.
    watchOffline({ offlineText: TM["TM-50"], onChange: () => syncSend() });
    input.addEventListener("input", () => { S.thread.draft = input.value; M.saveThread(store, jobId, S.thread); syncSend(); });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing && !touch()) { e.preventDefault(); composer.requestSubmit(); }
    });
    composer.addEventListener("submit", (e) => {
      e.preventDefault();
      if (sendBtn.dataset.mode === "stop") { S.ctl?.abort(); return; }
      if (sendBtn.getAttribute("aria-disabled") === "true") {
        if (!isOnline()) announce(TM["TM-51"]); else input.focus();
        return;
      }
      send(input.value);
    });

    // keyboard and composer height for the pinned composer (tim.css contract)
    const vv = window.visualViewport;
    const setKb = () => { vars.kb = vv ? Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)) : 0; paint(); };
    if (vv) { vv.addEventListener("resize", setKb); vv.addEventListener("scroll", setKb); }
    setKb();
    if ("ResizeObserver" in window) new ResizeObserver(() => { vars.composerH = Math.ceil(composer.getBoundingClientRect().height); paint(); }).observe(composer);

    // ---------------------------------------------------------------- the page: header, context, greeting, log
    const log = h("div", { class: "tim__log", role: "log", "aria-live": "off", "aria-label": "Conversation with Tim" });
    const ctxSlot = h("div"), top = h("div", { class: "stack" }), ideasSlot = h("div");
    root.replaceChildren(ctxSlot, top, ideasSlot, log);
    root.removeAttribute("aria-busy");
    const atBottom = () => window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 80;
    const keepBottom = (was) => { if (was) window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "auto" }); };

    const greeting = () => h("section", { class: "msg msg--tim" }, timHead(), h("div", { class: "msg__body" }, h("p", { text: TM[jobId ? "TM-12" : "TM-13"] }), h("p", { class: "tim-privacy", text: TM[jobId ? "TM-14" : "TM-15"] })));
    top.replaceChildren(greeting());
    function drawIdeas() {
      if (S.thread.messages.length || S.paused) { ideasSlot.replaceChildren(); return; }
      const ideas = TM[jobId ? "TM-18" : "TM-19"];
      ideasSlot.replaceChildren(h("section", { class: "tim-ideas", "aria-labelledby": "ideas-h" }, h("h2", { class: "section-title", id: "ideas-h", text: TM["TM-17"] }),
        h("ul", { class: "suggest-list" }, ideas.map((t) => h("li", {}, h("button", { type: "button", class: "suggest", dataset: { action: "idea" }, text: t }))))));
    }
    const drawMore = () => {
      more.replaceChildren(S.thread.messages.length ? h("button", { type: "button", class: "btn btn--quiet", dataset: { action: "new-chat" }, text: TM["TM-35"].button }) : "");
    };

    // ---------------------------------------------------------------- the job (job chat only)
    function drawContext() {
      if (!jobId) { ctxSlot.replaceChildren(); return; }
      if (!S.job) { ctxSlot.replaceChildren(h("div", { class: "tim-context tim-context--loading", "aria-busy": "true" }, h("span", { class: "skeleton skeleton--line" }))); return; }
      const j = S.job;
      const parts = [j.title, j.room, categoryLabel(j.category)].filter(Boolean).join(" · ");
      ctxSlot.replaceChildren(h("p", { class: "tim-context" }, icon("information-circle"), h("span", { class: "tim-context__text" }, h("span", { class: "visually-hidden", text: TM["TM-16"] }), parts, !ACTIVE.has(j.status) ? h("span", { class: "tim-context__note", text: TM["TM-37"] }) : null)));
    }
    const jobUrl = () => `/app/job/?id=${encodeURIComponent(jobId)}`;
    const prosUrl = () => `/app/job/pros/?id=${encodeURIComponent(jobId)}`;
    const jobEnv = () => ({
      get sb() { return auth.supabase; }, get me() { return S.me; }, get household() { return S.household; }, get members() { return S.members; },
      refresh: async () => { await loadJob(); drawLog(); },
    });
    async function loadJob() {
      const ctx = await loadHousehold(auth);
      if (!ctx.household) { location.replace("/app/start/"); return false; }
      Object.assign(S, { me: ctx.me, household: ctx.household, members: ctx.members });
      if (!jobId) return true;
      let job = null, cached = ctx.cached, hasPro = false;
      if (!cached) {
        try { job = await getJob(auth.supabase, jobId); hasPro = !!(await getPro(auth.supabase, jobId).catch(() => null)); } catch (e) { if (e.code === "not_authenticated") { toSession(); return false; } if (e.code !== "network_error") throw e; cached = true; }
      }
      if (cached) { const c = readCache(ctx.me); job = c?.jobs?.find((j) => j.id === jobId) ?? null; hasPro = !!c?.pros?.[jobId]; if (!job) throw Object.assign(new Error("network_error"), { code: "network_error" }); }
      if (!job || job.status === "cancelled") { removed(); return false; }
      S.job = job; S.hasPro = hasPro;
      return true;
    }
    function removed() {
      const C = TM["TM-61"];
      $("h1").textContent = C.title; composer.remove(); more.replaceChildren();
      root.replaceChildren(h("a", { class: "btn btn--primary", href: "/app/", text: C.button }));
      enterScreen(C.title);
    }

    // ---------------------------------------------------------------- one answer, drawn from a stored message or a live one
    /** What the pro card does here: a link, a button, or nothing. */
    function proAction() {
      if (!jobId) return "add";
      if (!S.job || !ACTIVE.has(S.job.status)) return null;
      if (S.hasPro) return "saved";
      return S.job.status === "needs_pro" ? "find-link" : "find";
    }
    function answerEl(id, m, { live = false, streaming = false } = {}) {
      const a = { level: m.level, fallback: m.fallback, emergency: m.emergency, video: m.video };
      const v = M.viewOf(a);
      const finished = m.state === "ok" || m.state === "truncated";
      const art = h("article", { class: "msg msg--tim", dataset: { id } }, h("h3", { class: "visually-hidden", text: TM["TM-26b"] }));
      const head = timHead();
      if (v.chip) head.append(levelChip(v.level));
      const body = h("div", { class: "msg__body" });
      if (v.emergencyCard) body.append(emergencyCard({ message: m.emergency, touch: touch(), live }));
      if ((finished || m.state === "streaming") && v.safetyCard) body.append(carefulCard());
      const text = h("div", { class: "tim-text" });
      renderText(text, m.content, { final: !streaming, reduced: reduced() });
      text.hidden = !text.children.length;
      body.append(text);
      if (streaming && !m.level && !m.emergency && !m.content) body.append(thinkingEl());
      if (finished && v.proCard) body.append(proCard({ action: proAction(), href: S.hasPro ? jobUrl() : prosUrl(), fallback: v.fallback }));
      if (m.state === "ok" && v.search) body.append(searchRow(m.video, id));
      const canFoot = !streaming && m.content.trim() && v.level !== "pro" && v.level !== "emergency";
      if (canFoot) {
        const foot = h("div", { class: "tim-foot" });
        if (m.state === "ok") { const cp = h("button", { type: "button", class: "btn btn--quiet", dataset: { action: "copy", id } }, icon("clipboard-document"), TM["TM-34"].button); foot.append(cp); }
        const act = proAction();
        if (act && act !== "saved") foot.append(act === "add" ? h("button", { type: "button", class: "btn btn--quiet", dataset: { action: "add-job" }, text: TM["TM-29"][1] }) : act === "find-link" ? h("a", { class: "btn btn--quiet", href: prosUrl(), text: TM["TM-29"][0] }) : h("button", { type: "button", class: "btn btn--quiet", dataset: { action: "needs-pro" }, text: TM["TM-29"][0] }));
        if (foot.children.length) body.append(foot);
      }
      const note = stateNotice(m, live);
      if (note) body.append(h("div", { class: "tim-status" }, note));
      art.append(head, body);
      return art;
    }
    function stateNotice(m, live) {
      switch (m.state) {
        case "stopped": return noticeEl({ text: TM["TM-54"] });
        case "cut": case "truncated": return noticeEl({ text: TM["TM-53"], error: true, live: live && !m.emergency, status: live && !!m.emergency, retry: true });
        case "error": { const f = M.failureFor({ code: m.code }); return noticeEl({ text: f.kind === "declined" ? TM["TM-59"] : f.copy === "TM-52" ? TM["TM-52"] : f.copy === "TM-53" ? TM["TM-53"] : TM["TM-55"], error: f.kind !== "declined", live: live && !m.emergency, status: live && !!m.emergency, retry: f.retry }); }
        default: return null;
      }
    }
    const noticeText = (f) => f.kind === "rate" ? (f.time ? TM["TM-56"](f.time) : TM["TM-67"]) : f.kind === "paused" ? TM["TM-57"].text : f.kind === "full" ? TM["TM-36"].text : f.kind === "no_household" ? TM["TM-63"].text : TM[f.copy];
    // A notice in Tim's place (a JSON error before any answer). An emergency message comes first and is never hidden by the error.
    function noticeBlock(n) {
      const f = n.f, box = h("article", { class: "msg msg--tim" }, h("h3", { class: "visually-hidden", text: TM["TM-26b"] }), timHead());
      const body = h("div", { class: "msg__body" });
      if (n.emergency) body.append(emergencyCard({ message: n.emergency, touch: touch(), live: true }));
      const text = noticeText(f);
      const quiet = f.kind === "rate" || f.kind === "paused";
      body.append(noticeEl({ text, error: !quiet, live: !n.emergency, retry: f.retry, newChat: f.newChat, link: f.goto ? { href: f.goto, text: TM["TM-63"].button } : null }));
      box.append(body); return box;
    }
    // Each stored message keeps its element until something it shows changes, so older answers never re-fade or re-announce.
    const cache = new WeakMap();
    const sigOf = (m) => m.role === "user" ? "u" : [m.state, proAction(), S.hasPro, S.job?.status, m.content.length].join("|");
    function elFor(m, i) {
      const sig = sigOf(m), hit = cache.get(m);
      if (hit && hit.sig === sig) return hit.el;
      const el = m.role === "user" ? youBubble(m.content) : answerEl(`a${i}`, m);
      cache.set(m, { sig, el });
      return el;
    }
    function drawLog({ keep = true } = {}) {
      const was = keep && atBottom();
      const nodes = S.thread.messages.map((m, i) => elFor(m, i));
      if (S.live?.el) nodes.push(S.live.el);
      if (S.notice) { S.notice.el ??= noticeBlock(S.notice); nodes.push(S.notice.el); }
      log.replaceChildren(...nodes);
      drawIdeas(); drawMore(); drawContext(); syncSend();
      keepBottom(was);
    }

    // ---------------------------------------------------------------- sending
    async function send(raw, { retry = false } = {}) {
      if (S.busy || S.paused || S.checking) return;
      S.checking = true;
      let now = ""; try { now = await currentUserId(auth); } finally { S.checking = false; }
      if (!now) { toSession(); return; }
      if (!M.ownsThread(S.thread, now)) { M.clearThread(store, jobId); location.reload(); return; } // another account signed in elsewhere: this chat isn't theirs, and nothing is sent
      let question = String(raw ?? "").trim();
      const ms = S.thread.messages;
      if (retry) { while (ms.length && ms.at(-1).role === "assistant") ms.pop(); question = ms.at(-1)?.role === "user" ? ms.pop().content : question; }
      const chk = M.checkQuestion(question);
      if (!chk.ok) return;
      if (!isOnline()) { announce(TM["TM-51"]); return; }
      S.notice = null;
      if (M.threadFull(S.thread)) { S.notice = { f: M.failureFor({ status: 400, error: "thread_full" }) }; drawLog(); return; }
      const body = M.apiMessages(S.thread, question);
      ms.push({ role: "user", content: question });
      S.thread.draft = ""; input.value = ""; M.saveThread(store, jobId, S.thread);
      S.busy = true; S.ctl = new AbortController(); setSendFace(true);
      const hadFocus = document.activeElement === sendBtn || document.activeElement === input;
      const wasIdea = document.activeElement?.dataset?.action === "idea";
      const live = { el: null, sig: "" }; S.live = live;
      const t0 = Date.now();
      let latest = M.newAnswer(), timer = null;
      // The streaming article is built once and only its text is updated; it is rebuilt only when the level, the emergency text or the thinking state changes.
      const draw = () => {
        const was = atBottom();
        const sig = JSON.stringify([latest.level, latest.fallback, latest.emergency, !latest.text && !latest.level && !latest.emergency]);
        if (!live.el || live.sig !== sig) {
          const m = { role: "assistant", content: latest.text, level: latest.level, fallback: latest.fallback, emergency: latest.emergency, video: null, state: "streaming" };
          const el = answerEl("live", m, { live: true, streaming: true });
          if (live.el?.isConnected) live.el.replaceWith(el); else log.append(el);
          live.el = el; live.sig = sig;
        } else {
          const box = live.el.querySelector(".tim-text");
          renderText(box, latest.text, { final: false, reduced: reduced() }); box.hidden = !box.children.length;
        }
        keepBottom(was);
      };
      drawLog(); draw(); say(TM["TM-27"]);
      if (wasIdea || hadFocus) sendBtn.focus({ preventScroll: true });
      syncSend();
      let failure = null, stopped = false;
      try {
        await askTim(auth, { jobId, messages: body }, { signal: S.ctl.signal, onUpdate: (a) => {
          latest = a;
          const ready = a.level || a.emergency || a.done || a.error || Date.now() - t0 >= 2000;
          if (ready) { clearTimeout(timer); timer = null; draw(); }
          else if (!timer) timer = setTimeout(() => { timer = null; draw(); }, Math.max(0, 2000 - (Date.now() - t0)));
        } });
      } catch (e) {
        if (e.message === "aborted") stopped = true;
        else failure = e instanceof TimHttpError ? M.failureFor({ status: e.status, error: e.error, retryAfter: e.retryAfter }) : M.failureFor({ status: 0 });
        if (e instanceof TimHttpError) failure.emergency = e.emergency;
      }
      clearTimeout(timer);
      const liveEl = live.el;
      S.live = null; S.busy = false; S.ctl = null; setSendFace(false);
      if (failure) {
        // nothing was answered: take her question back out, keep it in the box, and show why in Tim's place
        ms.pop(); S.thread.draft = question; input.value = question;
        if (failure.kind === "session") { M.saveThread(store, jobId, S.thread); toSession(); return; }
        if (failure.kind === "removed") { removed(); return; }
        if (failure.kind === "paused") S.paused = true;
        S.notice = { f: failure, emergency: failure.emergency };
        M.saveThread(store, jobId, S.thread); drawLog();
        if (failure.kind === "paused") pausedComposer();
        say(noticeText(failure));
        if (hadFocus && !S.paused) input.focus({ preventScroll: true });
        return;
      }
      const outcome = stopped ? "stopped" : M.outcomeOf(latest);
      const state = outcome === "ok" ? "ok" : outcome === "truncated" ? "truncated" : outcome === "stopped" ? "stopped" : outcome === "cut" ? "cut" : "error";
      const msg = { role: "assistant", content: latest.text, level: latest.level, fallback: latest.fallback, emergency: latest.emergency, video: latest.video, state, code: state === "error" ? outcome : null };
      ms.push(msg); M.saveThread(store, jobId, S.thread);
      // Finish in place: the streamed article stays in the page and takes its final contents, so nothing blinks.
      if (liveEl) { const fin = answerEl(`a${ms.length - 1}`, msg, { live: true }); liveEl.replaceChildren(...fin.childNodes); cache.set(msg, { sig: sigOf(msg), el: liveEl }); }
      drawLog({ keep: true });
      const view = M.viewOf(latest);
      say(state === "ok" ? statusFor(view) : state === "stopped" ? TM["TM-54"] : state === "error" ? (outcome === "declined" ? TM["TM-59"] : TM["TM-55"]) : TM["TM-53"]);
      if (state === "ok" && M.threadFull(S.thread)) { S.notice = { f: M.failureFor({ status: 400, error: "thread_full" }) }; drawLog(); }
      if (document.activeElement === sendBtn || document.activeElement === document.body) input.focus({ preventScroll: true });
    }
    function pausedComposer() {
      const C = TM["TM-57"];
      composer.querySelector(".tim-composer__row").replaceWith(h("a", { class: "btn btn--secondary", href: jobId ? jobUrl() : "/app/", text: jobId ? C.job : C.jobs }));
      err.replaceChildren(); why.hidden = true; counter.hidden = true;
    }

    // ---------------------------------------------------------------- events
    const addJobFromChat = (opener) => {
      const first = [...S.thread.messages].reverse().find((m) => m.role === "user")?.content ?? "";
      const firstQuestion = S.thread.messages.find((m) => m.role === "user")?.content ?? first;
      openJobForm({ sb: auth.supabase, household: S.household, members: S.members, me: S.me, title: M.titleFromQuestion(firstQuestion), titleNote: TM["TM-38"], opener,
        onSaved: (job) => needsAPro(jobEnv(), job, opener) });
    };
    document.addEventListener("click", async (e) => {
      const t = e.target.closest("[data-action]"); if (!t) return;
      const a = t.dataset.action;
      if (a === "idea") send(t.textContent);
      else if (a === "retry") { if (S.notice) { S.notice = null; const q = input.value; send(q); } else send("", { retry: true }); }
      else if (a === "new-chat") newChat();
      else if (a === "needs-pro") { if (S.job) needsAPro(jobEnv(), S.job, t); }
      else if (a === "add-job") addJobFromChat(t);
      else if (a === "copy") {
        const m = S.thread.messages[Number(String(t.dataset.id).slice(1))];
        try { await navigator.clipboard.writeText(m?.content ?? ""); toast(TM["TM-34"].toast); } catch { toast(TM["TM-34"].fail); }
      }
    });
    function newChat() {
      if (S.busy) S.ctl?.abort();
      const prev = S.thread;
      S.thread = M.emptyThread(uid); S.notice = null; M.clearThread(store, jobId); input.value = "";
      drawLog({ keep: false }); input.focus({ preventScroll: true });
      toast(TM["TM-35"].toast, { ms: 8000, action: { label: TM["TM-35"].undo, onClick: () => { S.thread = prev; M.saveThread(store, jobId, S.thread); drawLog({ keep: false }); input.value = prev.draft ?? ""; syncSend(); input.focus({ preventScroll: true }); } } });
    }

    // ---------------------------------------------------------------- start
    S.thread = M.loadThread(store, jobId, uid);
    input.value = S.thread.draft;
    if (jobId) backBtn.href = jobUrl();
    setBack("Jobs");
    drawContext(); drawIdeas(); drawMore(); syncSend();
    enterScreen(TM["TM-10"]);
    setUpdating(false);
    try {
      if (await loadJob()) {
        if (S.job) setBack(S.job.title, `Back to ${S.job.title}`);
        drawLog({ keep: false });
      }
    } catch (e) {
      if (e.code === "not_authenticated") { toSession(); return; }
      ctxSlot.replaceChildren(loadErrorCard(TM["TM-60"], () => location.reload()));
    }
  }
}
