// The ownership map from the planning-and-delegation skill, as data. Longest matching prefix wins,
// so supabase/tests/** belongs to qa-engineer while the rest of supabase/** is data-auth-engineer's.
export const OWNERSHIP = [
  ["docs/adr/", "software-architect"],
  ["docs/design/flows/", "ux-designer-apple-hig"],
  ["docs/design/", "ui-designer-apple-liquid-glass"],
  ["docs/security/", "security-expert"],
  ["docs/deployment-netlify.md", "netlify-engineer"],
  ["docs/api/", "*"], // each agent writes the API note for its own area
  ["docs/", "orchestrator"],
  [".claude/", "agent-builder"],
  ["netlify/functions-console/", "agent-console-engineer"], // Option A: the console is its own Netlify site
  ["netlify/lib/console/", "agent-console-engineer"],
  ["netlify/functions/", "api-integration-expert"],
  ["netlify/lib/", "api-integration-expert"],
  ["console-site/", "agent-console-engineer"],
  ["site/app/css/", "ui-designer-apple-liquid-glass"],
  ["site/app/js/data/", "data-auth-engineer"],
  ["site/app/", "mobile-pwa-expert"],
  ["site/_headers", "netlify-engineer"],
  ["netlify.toml", "netlify-engineer"],
  ["supabase/tests/", "qa-engineer"],
  ["supabase/", "data-auth-engineer"],
  ["tests/", "qa-engineer"],
];
export function ownerOf(path) {
  let best = null;
  for (const [prefix, owner] of OWNERSHIP) {
    if (path.startsWith(prefix) && (!best || prefix.length > best[0].length)) best = [prefix, owner];
  }
  return best?.[1] ?? null;
}
// Areas whose changes need a security review (planning-and-delegation, step 5).
export const SECURITY_REVIEW = [/^supabase\//, /^netlify\.toml$/, /^site\/_headers$/, /console/, /stripe|payment/i, /auth/i];
