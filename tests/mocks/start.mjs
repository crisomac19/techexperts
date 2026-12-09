// Start all four mocks (Supabase, Anthropic, GitHub, Google Places). Fixed ports for local runs (54321, 54331, 54332, 54333), ephemeral ports for self-tests.
import { startSupabaseMock } from "./supabase.mjs";
import { startAnthropicMock } from "./anthropic.mjs";
import { startGithubMock } from "./github.mjs";
import { startPlacesMock } from "./google-places.mjs";

// QA_PORT_OFFSET (an integer, default 0) shifts every fixed port so a second run can live beside another agent's (docs/qa/v2-plan.md).
export const PORT_OFFSET = Number.parseInt(process.env.QA_PORT_OFFSET ?? "0", 10) || 0;
export const LOCAL_PORTS = Object.freeze({ supabase: 54321 + PORT_OFFSET, anthropic: 54331 + PORT_OFFSET, github: 54332 + PORT_OFFSET, places: 54333 + PORT_OFFSET });

export async function startMocks({ fixedPorts = false, root = process.cwd(), supabase = {}, github = {} } = {}) {
  const p = fixedPorts ? LOCAL_PORTS : { supabase: 0, anthropic: 0, github: 0, places: 0 };
  const started = [];
  try {
    const sb = await startSupabaseMock({ port: p.supabase, ...supabase }); started.push(sb);
    const an = await startAnthropicMock({ port: p.anthropic }); started.push(an);
    const gh = await startGithubMock({ port: p.github, root, ...github }); started.push(gh);
    const pl = await startPlacesMock({ port: p.places }); started.push(pl);
    return { supabase: sb, anthropic: an, github: gh, places: pl, close: () => Promise.all([sb.close(), an.close(), gh.close(), pl.close()]) };
  } catch (e) {
    await Promise.all(started.map((s) => s.close()));
    throw e;
  }
}
