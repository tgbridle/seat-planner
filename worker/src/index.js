// The Cloudflare Worker behind the "Ask" box. It holds the Claude API key
// (as a secret, never in this repo), so the app can use Claude without the
// key ever reaching a browser.
//
// What keeps the cost down:
//   - it only answers the Seat Planner site (and the laptop copy of it);
//   - each visitor can ask a few times a minute and DAILY_LIMIT times a day;
//   - requests and answers have size limits (see ask.js);
//   - the Claude account is prepaid with auto-reload off, so when the
//     credit runs out the box just says it's unavailable.
import Anthropic from "@anthropic-ai/sdk";
import { askClaude, checkInput } from "./ask.js";

const SITES = ["https://tgbridle.github.io", "http://localhost:8080", "http://127.0.0.1:8080"];
const DAILY_LIMIT = 40;

const reply = (status, body, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    if (!SITES.includes(origin)) return reply(403, { error: "This only works from Seat Planner." });
    const cors = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Vary": "Origin",
    };
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (request.method !== "POST") return reply(405, { error: "Use POST." }, cors);

    const visitor = request.headers.get("CF-Connecting-IP") || "unknown";
    if (env.ASK_LIMITER) {
      const { success } = await env.ASK_LIMITER.limit({ key: visitor });
      if (!success) return reply(429, { error: "busy" }, cors);
    }
    if (env.ASK_COUNTS) {
      const key = `${new Date().toISOString().slice(0, 10)}:${visitor}`;
      const used = Number(await env.ASK_COUNTS.get(key)) || 0;
      if (used >= DAILY_LIMIT) return reply(429, { error: "daily" }, cors);
      await env.ASK_COUNTS.put(key, String(used + 1), { expirationTtl: 60 * 60 * 48 });
    }

    let body;
    try { body = await request.json(); } catch { return reply(400, { error: "Send JSON." }, cors); }
    const problem = checkInput(body);
    if (problem) return reply(400, { error: problem }, cors);

    try {
      const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
      const { reply: text, actions, cannot } = await askClaude(client, body.request.trim(), body.plan);
      return reply(200, { reply: text, actions, cannot }, cors);
    } catch (err) {
      console.error(err);
      const credit = err instanceof Anthropic.APIError && /credit balance/i.test(String(err.message));
      return reply(502, { error: credit ? "unavailable" : "failed" }, cors);
    }
  },
};
