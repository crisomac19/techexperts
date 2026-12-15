// Netlify Function: Hearthlist website chatbot.
//
// The browser posts { messages: [{ role, content }, ...] } to /api/chat.
// This function adds the system prompt, calls Claude with the API key from the
// ANTHROPIC_API_KEY environment variable (set it in the Netlify UI, never in code),
// and streams the reply text back as plain text.
//
// This endpoint is public on purpose (no login), so its risk is spend, not data. It is bounded by:
// a platform rate limit (config.rateLimit below), an Origin check, strict conversation limits,
// a low max_tokens and an optional kill switch (CHAT_ENABLED=false). See docs/security review N6/F4.

import Anthropic from "@anthropic-ai/sdk";
import { createAnthropicClient } from "../lib/anthropic-client.mjs";
import { SYSTEM_PROMPT } from "../lib/system-prompt.mjs";

const MODEL = "claude-opus-5-5";
const MAX_TURNS = 20; // keep in sync with site/assets/js/chat.js
const MAX_CHARS = 2000; // per user message; keep in sync with site/assets/js/chat.js
// Assistant turns come back from the browser, so they are untrusted input. Cap them too.
// 3,200 chars is about 800 tokens: a reply cut off at MAX_OUTPUT_TOKENS must still be accepted
// when the widget sends it back as history. Normal replies (2 to 5 sentences) are far shorter.
const MAX_ASSISTANT_CHARS = 3200;
const MAX_TOTAL_CHARS = 12000; // whole conversation, all roles
const MAX_BODY_CHARS = 60000; // raw request body, checked before parsing
const MAX_OUTPUT_TOKENS = 800; // the prompt asks for 2 to 5 sentences
const BUSY_MESSAGE = "The helper is busy right now. Please try again in a minute.";

const SECURITY_HEADERS = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex",
};

const json = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...SECURITY_HEADERS },
  });

const textResponse = (text) =>
  new Response(text, {
    status: 200,
    headers: { "Content-Type": "text/plain; charset=utf-8", ...SECURITY_HEADERS },
  });

// The site's own origins. No CORS headers are ever sent, so browsers on other sites can't read replies;
// this check also stops cross-site browser POSTs from spending our budget. A missing Origin is allowed
// (curl, server scripts; they can forge any Origin anyway), so the rate limit and the Claude spend limit cover those.
function allowedOrigins() {
  const out = new Set();
  for (const value of [process.env.URL, process.env.DEPLOY_PRIME_URL]) {
    if (!value) continue;
    try {
      out.add(new URL(value).origin);
    } catch {
      /* ignore a malformed env value */
    }
  }
  if (process.env.CONTEXT === "dev") out.add("http://localhost:8888");
  return out;
}

// Sec-Fetch-Site (set by browsers, not forgeable by page scripts) is checked in addition to Origin.
// same-origin passes; "none" (user-typed navigation) passes only for GET/HEAD; same-site and cross-site are refused.
// An absent header (curl, older browsers) leaves the decision to the Origin rule alone.
function fetchSiteAllowed(req) {
  const site = req.headers.get("sec-fetch-site");
  if (site === null) return true;
  const v = site.trim().toLowerCase();
  if (v === "same-origin") return true;
  if (v === "none") return req.method === "GET" || req.method === "HEAD";
  return false;
}

function originAllowed(req) {
  if (!fetchSiteAllowed(req)) return false;
  const origin = req.headers.get("origin");
  if (origin === null) return true;
  return allowedOrigins().has(origin);
}

function validate(body) {
  const messages = body && body.messages;
  if (!Array.isArray(messages) || messages.length === 0) return "Send at least one message.";
  if (messages.length > MAX_TURNS) return "This conversation is too long. Please refresh to start over.";
  let total = 0;
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i];
    const expected = i % 2 === 0 ? "user" : "assistant";
    if (!m || m.role !== expected || typeof m.content !== "string") return "Invalid conversation format.";
    if (!m.content.trim()) return "Messages can't be empty.";
    if (m.content.length > (m.role === "assistant" ? MAX_ASSISTANT_CHARS : MAX_CHARS)) return "That message is too long.";
    total += m.content.length;
  }
  if (total > MAX_TOTAL_CHARS) return "This conversation is too long. Please refresh to start over.";
  if (messages[messages.length - 1].role !== "user") return "The last message must come from you.";
  return null;
}

// Log only the error class, upstream status and request id. Never error.message: the SDK can echo input or key fragments (ADR 0008 section 7).
function errorLine(error) {
  const o = { fn: "chat", error_class: error?.constructor?.name };
  if (error?.status !== undefined) o.upstream_status = error.status;
  const rid = error?.requestID ?? error?.request_id;
  if (typeof rid === "string") o.request_id = rid;
  return JSON.stringify(o);
}

export default async (req) => {
  if (req.method !== "POST") return json(405, { error: "Method not allowed." });

  if (!originAllowed(req)) return json(403, { error: "Forbidden." });

  // Kill switch: only an explicit "false" turns the helper off, so an unset variable changes nothing.
  if (process.env.CHAT_ENABLED === "false") return textResponse(BUSY_MESSAGE);

  if (!process.env.ANTHROPIC_API_KEY) {
    console.error("ANTHROPIC_API_KEY is not set in the Netlify environment.");
    return json(500, { error: "The helper isn't configured yet. Please try again later." });
  }

  let body;
  try {
    const raw = await req.text();
    if (raw.length > MAX_BODY_CHARS) return json(400, { error: "That request is too large." });
    body = JSON.parse(raw);
  } catch {
    return json(400, { error: "Invalid request." });
  }
  const problem = validate(body);
  if (problem) return json(400, { error: problem });

  // Explicit apiKey, baseURL and logLevel (ADR 0003 section 3): one factory for the main site (ADR 0008 section 4).
  const client = createAnthropicClient();
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      let sentText = false;
      try {
        const response = client.beta.messages.stream({
          model: MODEL,
          max_tokens: MAX_OUTPUT_TOKENS,
          // A support chat does well at low effort and answers faster.
          output_config: { effort: "low" },
          // If a safety classifier declines a benign question, retry on the
          // model Anthropic recommends for that category instead of failing.
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
          cache_control: { type: "ephemeral" },
          system: SYSTEM_PROMPT,
          messages: body.messages.map((m) => ({ role: m.role, content: m.content })),
        });

        for await (const event of response) {
          if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
            sentText = true;
            controller.enqueue(encoder.encode(event.delta.text));
          }
        }

        const final = await response.finalMessage();
        if (final.stop_reason === "refusal") {
          controller.enqueue(
            encoder.encode(
              (sentText ? "\n\n" : "") +
                "Sorry, I can't help with that one. I'm happy to answer questions about Hearthlist or everyday home maintenance."
            )
          );
        } else if (final.stop_reason === "max_tokens") {
          controller.enqueue(encoder.encode("…"));
        }
      } catch (error) {
        if (error instanceof Anthropic.RateLimitError) {
          console.error(errorLine(error));
          controller.enqueue(encoder.encode(BUSY_MESSAGE));
        } else if (error instanceof Anthropic.AuthenticationError) {
          console.error("Anthropic authentication failed. Check ANTHROPIC_API_KEY in Netlify.");
          controller.enqueue(encoder.encode("The helper isn't configured correctly yet. Please try again later."));
        } else if (error instanceof Anthropic.APIError) {
          console.error(errorLine(error));
          controller.enqueue(encoder.encode("Sorry, something went wrong on our side. Please try again."));
        } else {
          console.error(errorLine(error)); // class only: never the message or the request body
          controller.enqueue(encoder.encode("Sorry, something went wrong on our side. Please try again."));
        }
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: { "Content-Type": "text/plain; charset=utf-8", ...SECURITY_HEADERS },
  });
};

// Platform rate limit (Netlify code-based rule; Free allows 2 per site): 20 requests per 60 s per IP and domain.
export const config = {
  path: "/api/chat",
  rateLimit: { windowLimit: 20, windowSize: 60, aggregateBy: ["ip", "domain"] },
};
