// Checks a web app manifest against the Chromium install criteria from
// MDN "Making PWAs installable" and web.dev "install-criteria".
// Usage: node check-manifest.mjs manifest.webmanifest
import { readFileSync } from "node:fs";

export function checkManifest(m) {
  const errors = [];
  const warnings = [];
  if (!m.name && !m.short_name) errors.push("needs name or short_name");
  const sizes = (m.icons ?? []).flatMap((i) => String(i.sizes ?? "").split(/\s+/));
  for (const s of ["192x192", "512x512"]) if (!sizes.includes(s)) errors.push(`icons must include ${s}`);
  if (!m.start_url) errors.push("needs start_url");
  const okDisplay = ["fullscreen", "standalone", "minimal-ui", "window-controls-overlay"];
  const display = [...(m.display_override ?? []), m.display].filter(Boolean);
  if (!display.some((d) => okDisplay.includes(d))) errors.push(`display must be one of ${okDisplay.join(", ")}`);
  if (m.prefer_related_applications === true) errors.push("prefer_related_applications must be absent or false");
  // Hearthlist conventions (not browser requirements):
  if (m.scope && m.start_url && !m.start_url.startsWith(m.scope)) errors.push("start_url must be inside scope");
  if (!m.id) warnings.push("set id so the installed app keeps its identity if start_url changes");
  if (!m.description || !(m.screenshots ?? []).length) warnings.push("add description and screenshots for the richer Android install dialog");
  if (!(m.icons ?? []).some((i) => (i.purpose ?? "").includes("maskable"))) warnings.push("add a maskable icon");
  return { ok: errors.length === 0, errors, warnings };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const result = checkManifest(JSON.parse(readFileSync(process.argv[2], "utf8")));
  console.log(JSON.stringify(result, null, 2));
  process.exit(result.ok ? 0 : 1);
}
