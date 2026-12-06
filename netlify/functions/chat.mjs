// Netlify Function: Hearthlist website chatbot.
//
// The browser posts { messages: [{ role, content }, ...] } to /api/chat.
// This function adds the system prompt, calls Claude with the API key from the
// ANTHROPIC_API_KEY environment variable (set it in the Netlify UI, never in code),
// and streams the reply text back as plain text.

import Anthropic from "@anthropic-ai/sdk";
import { SYSTEM_PROMPT } from "../lib/system-prompt.mjs";

const MODEL = "claude-opus-5-5";
const MAX_TURNS = 20; // keep in sync with site/assets/js/chat.js
const MAX_CHARS = 2000;

const json = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

function validate(body) {
  const messages = body && body.messages;
  if (!Array.isArray(messages) || messages.length === 0) return "Send at least one message.";
  if (messages.length > MAX_TURNS) return "This conversation is too long. Please refresh to start over.";
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i];
    const expected = i % 2 === 0 ? "user" : "assistant";
    if (!m || m.role !== expected || typeof m.content !== "string") return "Invalid conversation format.";
    if (!m.content.trim()) return "Messages can't be empty.";
    if (m.content.length > MAX_CHARS * (m.role === "assistant" ? 4 : 1)) return "That message is too long.";
  }
  if (messages[messages.length - 1].role !== "user") return "The last message must come from you.";
  return null;
}

export default async (req) => {
  if (req.method !== "POST") return json(405, { error: "Method not allowed." });

  if (!process.env.ANTHROPIC_API_KEY) {
    console.error("ANTHROPIC_API_KEY is not set in the Netlify environment.");
    return json(500, { error: "The helper isn't configured yet. Please try again later." });
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return json(400, { error: "Invalid request." });
  }
  const problem = validate(body);
  if (problem) return json(400, { error: problem });

  const client = new Anthropic();
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      let sentText = false;
      try {
        const response = client.beta.messages.stream({
          model: MODEL,
          max_tokens: 4096,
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
          console.error("Anthropic rate limit:", error.message);
          controller.enqueue(encoder.encode("The helper is busy right now. Please try again in a minute."));
        } else if (error instanceof Anthropic.AuthenticationError) {
          console.error("Anthropic authentication failed. Check ANTHROPIC_API_KEY in Netlify.");
          controller.enqueue(encoder.encode("The helper isn't configured correctly yet. Please try again later."));
        } else if (error instanceof Anthropic.APIError) {
          console.error(`Anthropic API error ${error.status}:`, error.message);
          controller.enqueue(encoder.encode("Sorry, something went wrong on our side. Please try again."));
        } else {
          console.error("Chat function error:", error);
          controller.enqueue(encoder.encode("Sorry, something went wrong on our side. Please try again."));
        }
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
};

export const config = { path: "/api/chat" };
