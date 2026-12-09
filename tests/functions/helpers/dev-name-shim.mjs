// Until Iris adds DEV_GOOGLE_PLACES_URL to DEV_NAMES (ADR 0006 card P2), devBaseUrl("DEV_GOOGLE_PLACES_URL") throws a TypeError.
// Call installDevNameShim() BEFORE importing netlify/lib/places.mjs: if the real allow-list lacks the name, the module is mocked with the same
// double gate (CONTEXT=dev and loopback host). Once the real list has the name this does nothing, and the tests run against the real module.
import { mock } from "node:test";

export const NAME = "DEV_GOOGLE_PLACES_URL";
export async function installDevNameShim() {
  const href = new URL("../../../netlify/lib/auth/dev-override.mjs", import.meta.url).href;
  const real = await import(href);
  if (real.DEV_NAMES.includes(NAME)) return { shimmed: false };
  const devBaseUrl = (name) => {
    if (name !== NAME) return real.devBaseUrl(name);
    const raw = process.env[name];
    if (!raw || process.env.CONTEXT !== "dev") return undefined;
    try {
      const u = new URL(raw);
      return (u.protocol === "http:" || u.protocol === "https:") && ["127.0.0.1", "localhost"].includes(u.hostname) && !u.username && !u.password && !u.search && !u.hash
        ? u.href.replace(/\/+$/, "") : undefined;
    } catch { return undefined; }
  };
  mock.module(href, { namedExports: { ...real, devBaseUrl } });
  return { shimmed: true };
}
