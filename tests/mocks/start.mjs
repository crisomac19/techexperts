// Start all three mocks. Fixed ports for local runs (54321-54323), ephemeral ports for self-tests.
import { startSupabaseMock } from "./supabase.mjs";
import { startAnthropicMock } from "./anthropic.mjs";
import { startGithubMock } from "./github.mjs";

export const LOCAL_PORTS = Object.freeze({ supabase: 54321, anthropic: 54322, github: 54323 });

export async function startMocks({ fixedPorts = false, root = process.cwd(), supabase = {}, github = {} } = {}) {
  const p = fixedPorts ? LOCAL_PORTS : { supabase: 0, anthropic: 0, github: 0 };
  const started = [];
  try {
    const sb = await startSupabaseMock({ port: p.supabase, ...supabase }); started.push(sb);
    const an = await startAnthropicMock({ port: p.anthropic }); started.push(an);
    const gh = await startGithubMock({ port: p.github, root, ...github }); started.push(gh);
    return { supabase: sb, anthropic: an, github: gh, close: () => Promise.all([sb.close(), an.close(), gh.close()]) };
  } catch (e) {
    await Promise.all(started.map((s) => s.close()));
    throw e;
  }
}
