// The main site's one Anthropic client factory (ADR 0003 section 3, ADR 0008 section 4). chat.mjs and tim.mjs both use it.
// Explicit apiKey and baseURL always, so the SDK's own ANTHROPIC_BASE_URL, ANTHROPIC_AUTH_TOKEN and profile fallbacks never apply.
// logLevel "warn": the SDK reads ANTHROPIC_LOG from env and "debug" could put request details in function logs (review P1-8).
// The caller checks that ANTHROPIC_API_KEY is set first (500 or 503 "not configured").
// maxRetries is passed only when given: chat keeps the SDK default, Tim passes 0 (a retry would spend time and money we don't have).
import Anthropic from "@anthropic-ai/sdk";
import { devBaseUrl } from "./auth/dev-override.mjs";

export function createAnthropicClient({ maxRetries } = {}) {
  return new Anthropic({
    apiKey: process.env.ANTHROPIC_API_KEY,
    baseURL: devBaseUrl("DEV_ANTHROPIC_BASE_URL") ?? "https://api.anthropic.com",
    logLevel: "warn",
    ...(maxRetries !== undefined ? { maxRetries } : {}),
  });
}
