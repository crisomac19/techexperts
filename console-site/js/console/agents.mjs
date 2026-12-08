// A1 Agents list (agent-console.md section 4; fields from docs/api/console.md section 2). All agent text is data: textContent only.
import { h, disclosure, focusTitle, plural, uid } from "./dom.mjs";

export const agentByName = (payload, name) => (payload?.agents ?? []).find((a) => a.name === name) ?? null;
export const personaOf = (a) => a?.persona || a?.name || "the agent";

function card(a, { compact, active }) {
  const persona = a.persona || a.name;
  const alias = a.modelAlias || "default";
  const kn = Array.isArray(a.knowledge) ? a.knowledge : [];
  const li = h(`li.agent-card${active ? ".agent-card--active" : ""}`, active ? { "aria-current": "true" } : null,
    h("h2.agent-card__name", persona),
    a.persona ? h("p.agent-card__role", a.name) : null,
    h("p.agent-card__model", "Model: ", h("b", a.model), ` (${alias})`),
    compact ? null : h("p.agent-card__line", a.personality || ""));
  if (!compact) {
    const kid = uid("knowledge"), pid = uid("prompt");
    const skills = Array.isArray(a.skills) ? a.skills : [];
    const writeArea = Array.isArray(a.writeArea) ? a.writeArea : [];
    li.append(h("div.agent-card__disclosures",
      disclosure({
        id: kid,
        label: `Knowledge (${plural(kn.length, "file")})`,
        panel: kn.length ? h("ul.file-list", { role: "list" }, kn.map((p) => h("li", p))) : h("p", "No knowledge files."),
      }),
      disclosure({
        id: pid,
        label: "Show prompt",
        openLabel: "Hide prompt",
        panel: () => [
          h("h3", `Instructions for ${persona}`),
          h("p.small.muted", `From .claude/agents/${a.name}.md, as of this deploy. Read-only.`),
          skills.length ? h("p.small", `${persona} also gets these skills and knowledge files when it answers: ${skills.join(", ")}`) : null,
          h("p.small", writeArea.length ? `${persona} can propose changes to: ${writeArea.join(", ")}` : `${persona} can't propose changes from the console. Its work goes through Claude Code.`),
          a.promptTruncated ? h("p.small", "This prompt is long, so only the start is shown.") : null,
          h("div.prompt-box", { role: "region", "aria-label": `Instructions for ${persona}`, tabindex: "0", text: a.prompt ?? "" }),
          h("p.small.muted", "Fields such as tools and hooks belong to Claude Code and don't apply here."),
        ],
      })));
  }
  li.append(h("div.agent-card__action",
    h("button.btn.btn--primary", { type: "button", onclick: () => { window.location.hash = `#/agents/${encodeURIComponent(a.name)}`; } }, `Chat with ${persona}`)));
  return li;
}

/** Full page (h1 + list) or, with compact, only the list for the two-pane chat view. */
export function renderAgents(ctx, { compact = false, active = null } = {}) {
  const payload = ctx.getAgents();
  const agents = payload?.agents ?? [];
  const list = h("ul.agent-list", { role: "list" }, agents.map((a) => card(a, { compact, active: a.name === active })));
  if (compact) return list;

  const n = agents.length;
  const head = h("div.page-head",
    h("h1.page-title", { tabindex: "-1" }, "Agents"),
    h("p.page-lede", h("span", `${plural(n, "agent")}.`), " Each reads its own instructions and files from this deploy of the console."),
    h("p.page-meta", "A change to an agent's files shows here after the console is redeployed."));
  ctx.main.append(head);
  if (n === 0) {
    ctx.main.append(h("section.card.empty",
      h("h2.empty__title", "No agents found"),
      h("p.empty__text", "This deploy of the console has no agent files in .claude/agents. Redeploy the console site, then reload."),
      h("button.btn.btn--primary", { type: "button", onclick: () => reload(ctx) }, "Reload")));
  } else ctx.main.append(list);
  focusTitle("Agents", ctx.main);
  return undefined;
}

async function reload(ctx) {
  if (!navigator.onLine) return ctx.announce("You're offline. Connect to carry on.");
  const r = await ctx.api.agents();
  if (r.ok) { ctx.setAgents(r.json); window.dispatchEvent(new HashChangeEvent("hashchange")); return undefined; }
  if (r.denied) return undefined;
  ctx.main.append(h("section.card", { role: "alert" },
    h("p", "Couldn't load the agents. Try again in a moment."),
    h("button.btn.btn--secondary.btn--auto", { type: "button", onclick: () => reload(ctx) }, "Try again")));
  return undefined;
}
