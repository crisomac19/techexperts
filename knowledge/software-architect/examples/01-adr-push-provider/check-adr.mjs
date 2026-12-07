// Checks an ADR file against the team's template (specs-and-api-notes skill + Nygard's parts).
// Usage: node check-adr.mjs docs/adr/0001-web-push-provider.md   (exit 1 on problems)
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { pathToFileURL } from "node:url";

const STATUSES = /^(proposed|accepted|deprecated|superseded by \d{4})$/;
const REQUIRED = ["Context", "Decision", "Consequences", "Alternatives"];

export function checkAdr(text, fileName) {
  const problems = [];
  const m = /^(\d{4})-[a-z0-9]+(?:-[a-z0-9]+)*\.md$/.exec(fileName);
  if (!m) problems.push("file name must be NNNN-short-title.md (lowercase, hyphens)");
  const title = /^# (\d{4}) (.+)$/m.exec(text);
  if (!title) problems.push("first heading must be '# NNNN Title'");
  else if (m && title[1] !== m[1]) problems.push(`title number ${title[1]} doesn't match file number ${m[1]}`);
  const status = /^Status: (.+)$/m.exec(text);
  if (!status || !STATUSES.test(status[1].trim())) problems.push("Status must be proposed | accepted | deprecated | superseded by NNNN");
  const sections = {};
  for (const part of text.split(/^## /m).slice(1)) {
    const [head, ...rest] = part.split("\n");
    sections[head.trim()] = rest.join("\n").trim();
  }
  for (const s of REQUIRED) if (!sections[s]) problems.push(`missing or empty section: ${s}`);
  if (sections.Decision && !/\bWe will\b/.test(sections.Decision)) problems.push("Decision should say 'We will …' in active voice");
  if (sections.Consequences && !/negative|harder|cost|risk/i.test(sections.Consequences))
    problems.push("Consequences should list the downsides too, not only the positives");
  if (/\bTBD\b/.test(text)) problems.push("no TBD: give an owner and a date instead");
  return problems;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const file = process.argv[2];
  const problems = checkAdr(readFileSync(file, "utf8"), basename(file));
  for (const p of problems) console.error(`${file}: ${p}`);
  process.exit(problems.length ? 1 : 0);
}
