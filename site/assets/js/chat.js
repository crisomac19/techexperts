// Hearthlist chat widget. Talks to the Netlify Function at /api/chat,
// which holds the Anthropic API key server-side. The key never reaches the browser.
(function () {
  'use strict';

  var ENDPOINT = '/api/chat';
  var MAX_TURNS = 20;           // keep in sync with netlify/functions/chat.mjs
  var MAX_CHARS = 2000;
  var GREETING = 'Hi! I’m the Hearthlist helper. Ask me how Hearthlist works, what the plans include, or a home question like “is a dripping faucet a DIY fix?”';
  var SUGGESTIONS = ['How does sharing jobs with my partner work?', 'What’s in the Household plan?', 'Should I flush my water heater?'];

  var history = [];             // [{role, content}] sent to the server
  var busy = false;

  // ---------- Build the widget ----------
  var launcher = document.createElement('button');
  launcher.type = 'button';
  launcher.className = 'hl-chat-launcher';
  launcher.setAttribute('aria-expanded', 'false');
  launcher.setAttribute('aria-controls', 'hl-chat');
  launcher.setAttribute('aria-label', 'Chat with the Hearthlist helper');
  launcher.innerHTML = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z"/><path d="M8 9.5h8M8 12.5h5"/></svg><span class="hl-chat-launcher-label">Ask Hearthlist</span>';

  var panel = document.createElement('section');
  panel.id = 'hl-chat';
  panel.className = 'hl-chat';
  panel.hidden = true;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Hearthlist helper chat');
  panel.innerHTML =
    '<div class="hl-chat-head">' +
      '<svg width="28" height="28" viewBox="0 0 32 32" aria-hidden="true"><path d="M4 15 16 5l12 10v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z" fill="#E0674F"/><path d="M16 26c-3 0-5-2-5-4.6 0-2.6 2.6-4 3.4-6.4.6 1.8 1.6 2.4 2.4 3 .3-1 .4-2 .2-3 2.3 1.6 4 3.8 4 6.4 0 2.6-2 4.6-5 4.6z" fill="#FFFFFF"/></svg>' +
      '<div><strong>Hearthlist helper</strong><small>AI assistant · answers may be imperfect</small></div>' +
      '<button type="button" class="hl-chat-close" aria-label="Close chat">×</button>' +
    '</div>' +
    '<div class="hl-chat-log" aria-live="polite"></div>' +
    '<div class="hl-chat-suggest"></div>' +
    '<form class="hl-chat-form">' +
      '<label for="hl-chat-input" style="position:absolute;left:-9999px">Your message</label>' +
      '<textarea id="hl-chat-input" rows="1" maxlength="' + MAX_CHARS + '" placeholder="Ask about your home or Hearthlist…"></textarea>' +
      '<button type="submit" aria-label="Send"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 12h15M13 6l6 6-6 6"/></svg></button>' +
    '</form>' +
    '<div class="hl-chat-note">For anything involving gas, live wiring or structural damage, call a licensed pro.</div>';

  document.body.appendChild(panel);
  document.body.appendChild(launcher);

  var log = panel.querySelector('.hl-chat-log');
  var suggest = panel.querySelector('.hl-chat-suggest');
  var form = panel.querySelector('.hl-chat-form');
  var input = panel.querySelector('textarea');
  var sendBtn = form.querySelector('button');
  var closeBtn = panel.querySelector('.hl-chat-close');

  function addMsg(kind, text) {
    var el = document.createElement('div');
    el.className = 'hl-msg hl-msg-' + kind;
    el.textContent = text;
    log.appendChild(el);
    log.scrollTop = log.scrollHeight;
    return el;
  }

  addMsg('bot', GREETING);
  SUGGESTIONS.forEach(function (s) {
    var b = document.createElement('button');
    b.type = 'button';
    b.textContent = s;
    b.addEventListener('click', function () { send(s); });
    suggest.appendChild(b);
  });

  function open(state) {
    panel.hidden = !state;
    launcher.setAttribute('aria-expanded', String(state));
    if (state) input.focus(); else launcher.focus();
  }
  launcher.addEventListener('click', function () { open(panel.hidden); });
  closeBtn.addEventListener('click', function () { open(false); });
  panel.addEventListener('keydown', function (e) { if (e.key === 'Escape') open(false); });

  input.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit ? form.requestSubmit() : send(input.value); }
  });
  form.addEventListener('submit', function (e) { e.preventDefault(); send(input.value); });

  function setBusy(state) {
    busy = state;
    sendBtn.disabled = state;
    input.disabled = state;
  }

  async function send(raw) {
    var text = (raw || '').trim().slice(0, MAX_CHARS);
    if (!text || busy) return;
    suggest.hidden = true;
    input.value = '';
    addMsg('user', text);
    history.push({ role: 'user', content: text });
    if (history.length > MAX_TURNS) history = history.slice(history.length - MAX_TURNS);
    // The server requires the conversation to start with a user turn.
    while (history.length && history[0].role !== 'user') history.shift();

    setBusy(true);
    var bubble = addMsg('bot', '');
    bubble.innerHTML = '<span class="hl-typing" aria-label="Thinking"><span></span><span></span><span></span></span>';
    var reply = '';

    try {
      var res = await fetch(ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: history })
      });
      if (!res.ok || !res.body) {
        var msg = 'Sorry, the helper is unavailable right now.';
        try { var j = await res.json(); if (j && j.error) msg = j.error; } catch (_) {}
        throw new Error(msg);
      }
      var reader = res.body.getReader();
      var decoder = new TextDecoder();
      for (;;) {
        var chunk = await reader.read();
        if (chunk.done) break;
        reply += decoder.decode(chunk.value, { stream: true });
        bubble.textContent = reply;
        log.scrollTop = log.scrollHeight;
      }
      reply = reply.trim();
      if (!reply) throw new Error('Sorry, I didn’t get a reply. Please try again.');
      bubble.textContent = reply;
      history.push({ role: 'assistant', content: reply });
    } catch (err) {
      bubble.remove();
      history.pop(); // drop the unanswered user turn so the next send stays valid
      addMsg('error', err && err.message ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
      input.focus();
    }
  }
})();
