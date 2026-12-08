import AxeBuilder from "@axe-core/playwright";
import { expect } from "@playwright/test";

export const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

/** Fails with the rule ids, targets and a help URL for each violation. */
export async function expectNoAxeViolations(page, label = "") {
  const r = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
  const summary = r.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")} ${v.helpUrl}`);
  expect(summary, `axe violations${label ? ` on ${label}` : ""}`).toEqual([]);
}
