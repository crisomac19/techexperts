// Landing-page chat widget in a real browser (Chromium), with /api/chat stubbed.
// Never calls the real Claude API. Not part of `npm test` (needs @playwright/test, which is
// not a repo dependency): run it from a scratch install, see docs/qa/owner-decisions-verification.md.
//   SITE_DIR=<repo>/site npx playwright test chat-widget.spec.mjs --trace off
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const SITE = path.resolve(process.env.SITE_DIR || new URL('../../site', import.meta.url).pathname);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.webp': 'image/webp', '.json': 'application/json' };
const BUSY = 'The helper is busy right now. Please try again in a minute.';

let server, base;
test.beforeAll(async () => {
  server = http.createServer(async (req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const file = path.join(SITE, path.normalize(p));
    if (!file.startsWith(SITE)) { res.writeHead(403).end(); return; }
    try {
      const body = await readFile(file);
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' }).end(body);
    } catch { res.writeHead(404).end('not found'); }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.afterAll(() => server.close());

// Same rules as validate() in netlify/functions/chat.mjs.
function serverRules(body) {
  const L = { turns: 20, user: 2000, assistant: 3200, total: 12000 };
  const m = body && body.messages;
  if (!Array.isArray(m) || !m.length) return 'empty';
  if (m.length > L.turns) return 'too many messages';
  let total = 0;
  for (let i = 0; i < m.length; i++) {
    const exp = i % 2 === 0 ? 'user' : 'assistant';
    if (!m[i] || m[i].role !== exp || typeof m[i].content !== 'string') return 'bad order';
    if (m[i].content.length > (m[i].role === 'assistant' ? L.assistant : L.user)) return 'message too long';
    total += m[i].content.length;
  }
  if (total > L.total) return 'too long overall';
  if (m[m.length - 1].role !== 'user') return 'must end with user';
  return null;
}

async function setup(page, handler) {
  const consoleProblems = [];
  const external = [];
  page.on('console', (msg) => { if (msg.type() === 'error' || msg.type() === 'warning') consoleProblems.push(`${msg.type()}: ${msg.text()}`); });
  page.on('pageerror', (e) => consoleProblems.push(`pageerror: ${e.message}`));
  // Anything that is not the local server is answered empty (no third party is contacted); record it.
  await page.route((url) => url.origin !== base, (route) => { external.push(route.request().url()); route.fulfill({ status: 200, contentType: 'text/css', body: '' }); });
  const requests = [];
  await page.route('**/api/chat', async (route) => {
    const body = route.request().postDataJSON();
    requests.push(body);
    await handler(route, body, requests.length);
  });
  await page.goto(base + '/');
  await page.getByRole('button', { name: 'Chat with the Hearthlist helper' }).click();
  return { consoleProblems, external, requests };
}

const ask = async (page, text) => {
  const box = page.getByLabel('Your message');
  await box.fill(text);
  await page.getByRole('button', { name: 'Send' }).click();
};
const reply = (text) => (route) => route.fulfill({ status: 200, contentType: 'text/plain; charset=utf-8', body: text });

test('chat widget: a normal reply is shown', async ({ page }) => {
  const s = await setup(page, reply('Sharing jobs is easy: anyone can claim one.'));
  await ask(page, 'How does sharing jobs work?');
  await expect(page.locator('.hl-msg-user')).toHaveText('How does sharing jobs work?');
  await expect(page.locator('.hl-msg-bot').last()).toHaveText('Sharing jobs is easy: anyone can claim one.');
  expect(s.requests[0].messages).toEqual([{ role: 'user', content: 'How does sharing jobs work?' }]);
  expect(s.consoleProblems).toEqual([]);
});

test('chat widget: a long conversation keeps working, never a 400 (history trimming)', async ({ page }) => {
  let rejected = 0;
  const longReply = 'a'.repeat(3000);
  const s = await setup(page, async (route, body) => {
    const problem = serverRules(body);
    if (problem) { rejected++; return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: problem }) }); }
    return route.fulfill({ status: 200, contentType: 'text/plain; charset=utf-8', body: longReply });
  });
  const turns = 14;
  for (let i = 1; i <= turns; i++) {
    await ask(page, `Question ${i} ` + 'q'.repeat(1900));
    await expect(page.locator('.hl-msg-bot')).toHaveCount(i + 1); // greeting + i replies
  }
  expect(rejected).toBe(0);
  await expect(page.locator(".hl-msg-error")).toHaveCount(0);
  expect(s.requests).toHaveLength(turns);
  // The untrimmed history would be about 14 x 4,900 chars; what was sent stayed within the server cap, and was trimmed.
  const last = s.requests[turns - 1].messages;
  const total = last.reduce((n, m) => n + m.content.length, 0);
  expect(total).toBeLessThanOrEqual(12000);
  expect(last.length).toBeLessThan(2 * turns - 1);
  expect(last[0].role).toBe('user');
  expect(last[last.length - 1].content.startsWith(`Question ${turns} `)).toBe(true);
  expect(s.consoleProblems.filter((m) => !/400/.test(m))).toEqual([]);
  expect(s.consoleProblems).toEqual([]);
});

test('chat widget: a 400 shows the friendly reset message, and the next question works', async ({ page }) => {
  const s = await setup(page, async (route, _b, n) => {
    if (n === 1) return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'Invalid conversation format.' }) });
    return route.fulfill({ status: 200, contentType: 'text/plain; charset=utf-8', body: 'Fresh start answer.' });
  });
  await ask(page, 'first question');
  await expect(page.locator('.hl-msg-error')).toHaveText('That conversation got too long for me to follow, so I’ve started a fresh one. Please ask your question again.');
  await expect(page.locator('.hl-msg-error')).not.toContainText('Invalid conversation format');
  await ask(page, 'second question');
  await expect(page.locator('.hl-msg-bot').last()).toHaveText('Fresh start answer.');
  expect(s.requests[1].messages).toEqual([{ role: 'user', content: 'second question' }]); // history was reset
  expect(s.consoleProblems.filter((m) => !/status of 400/.test(m))).toEqual([]);
});

test('chat widget: the busy text (CHAT_ENABLED=false answer) is displayed', async ({ page }) => {
  const s = await setup(page, reply(BUSY));
  await ask(page, 'hello');
  await expect(page.locator('.hl-msg-bot').last()).toHaveText(BUSY);
  expect(s.consoleProblems).toEqual([]);
});

test('chat widget: a 429 from the platform rate limit shows a plain message, input comes back', async ({ page }) => {
  const s = await setup(page, (route) => route.fulfill({ status: 429, contentType: 'text/plain', body: 'Too Many Requests' }));
  await ask(page, 'hello');
  await expect(page.locator('.hl-msg-error')).toHaveText('Sorry, the helper is unavailable right now.');
  await expect(page.getByLabel('Your message')).toBeEnabled();
  expect(s.consoleProblems.filter((m) => !/status of 429/.test(m))).toEqual([]);
});

const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

test('chat widget: axe on the open chat panel finds nothing, and Escape returns focus to the launcher', async ({ page }, testInfo) => {
  const s = await setup(page, reply('ok'));
  await expect(page.locator('#hl-chat')).toBeVisible();
  const panel = await new AxeBuilder({ page }).include('#hl-chat').withTags(WCAG).analyze();
  await testInfo.attach('axe-panel', { body: JSON.stringify(panel.violations.map((v) => ({ id: v.id, targets: v.nodes.map((n) => n.target) })), null, 2), contentType: 'application/json' });
  expect(panel.violations).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(page.locator('#hl-chat')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Chat with the Hearthlist helper' })).toBeFocused();
  expect(s.consoleProblems).toEqual([]);
});

// Whole page with the widget open. Known findings are fingerprinted by rule id (not snapshotted whole).
// Both exist on origin/main and are not introduced by the chat changes: see docs/qa/owner-decisions-verification.md (B1, B2).
// A NEW rule id fails this test; fixing a known one makes the list below stale, so shrink it then.
test('chat widget: axe on the whole page shows no violation beyond the known two', async ({ page }) => {
  await setup(page, reply('ok'));
  const all = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  const ids = [...new Set(all.violations.map((v) => v.id))].sort();
  expect(ids).toEqual(['color-contrast', 'label-content-name-mismatch']);
});

// B1: the launcher shows "Ask Hearthlist" but its aria-label is "Chat with the Hearthlist helper"
// (WCAG 2.5.3 Label in Name, level A). Expected to FAIL until the owner of chat.js fixes it; remove test.fail then.
test('chat widget: launcher accessible name contains its visible text (B1, known bug)', async ({ page }) => {
  test.fail(true, 'B1: aria-label does not contain the visible text "Ask Hearthlist"');
  await setup(page, reply('ok'));
  const launcher = page.locator('.hl-chat-launcher');
  const visible = (await launcher.locator('.hl-chat-launcher-label').innerText()).trim().toLowerCase();
  const name = (await launcher.getAttribute('aria-label')).toLowerCase();
  expect(name).toContain(visible);
});
