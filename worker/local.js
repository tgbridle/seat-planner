// A stand-in for the Cloudflare Worker, for trying the "Ask" box on the
// laptop: it answers at http://localhost:8787/ask, the address the app uses
// when it's opened from localhost.
//
//   cd worker
//   npm install          (once)
//   node local.js
//
// It uses your own Claude credentials on this computer: `ant auth login`,
// or ANTHROPIC_API_KEY. Each request costs a fraction of a penny.
//
//   node local.js --pretend
// answers a few requests from a script instead, without Claude, for trying
// the screens for free: "split evenly", "down to 2 tables", "remove all
// tables", "keep <first name> away from <first name>". Anything else gets
// "can't do that".
import http from "node:http";
import Anthropic from "@anthropic-ai/sdk";
import { askClaude, checkInput } from "./src/ask.js";

const PORT = 8787;
const PRETEND = process.argv.includes("--pretend");
const client = PRETEND ? null : new Anthropic();

function pretend(request, plan) {
  const text = request.toLowerCase();
  const tables = [...plan.matchAll(/^(T\d+) /gm)].map(m => m[1]);
  const guestCalled = first => (plan.match(new RegExp(`(G\\d+) ${first}\\b`, "i")) || [])[1];
  const answer = (reply, actions, cannot = []) => ({ reply, actions, cannot });
  if (/split|spread|even/.test(text)) return answer("I'll share everyone out evenly.", [{ type: "split_evenly", tables: [], include_unseated: true }]);
  const down = text.match(/(?:down to|consolidate.*?|only) (\d+)/);
  if (down) return answer(`I'll go down to ${down[1]} tables.`, [{ type: "consolidate", count: Number(down[1]), keep: [] }]);
  if (/remove all tables/.test(text)) return answer("I'll remove the tables and keep everyone on the guest list.", [{ type: "remove_tables", tables }]);
  const apart = text.match(/keep (\w+) away from (\w+)/);
  if (apart && guestCalled(apart[1]) && guestCalled(apart[2])) {
    return answer("I'll keep them at different tables.", [{ type: "add_preference", rule: "differentTable", a: guestCalled(apart[1]), b: guestCalled(apart[2]) }]);
  }
  return answer("", [], ["Pretend mode only knows a few requests, so it can't do that one."]);
}

http.createServer(async (req, res) => {
  const origin = req.headers.origin || "";
  const allowed = /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin);
  const headers = { "Content-Type": "application/json", ...(allowed && {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  }) };
  const send = (status, body) => { res.writeHead(status, headers); res.end(body == null ? "" : JSON.stringify(body)); };
  if (!allowed) return send(403, { error: "Only from localhost." });
  if (req.method === "OPTIONS") return send(204);
  if (req.method !== "POST" || req.url !== "/ask") return send(404, { error: "Not here." });

  let raw = "";
  for await (const chunk of req) raw += chunk;
  let body;
  try { body = JSON.parse(raw); } catch { return send(400, { error: "Send JSON." }); }
  const problem = checkInput(body);
  if (problem) return send(400, { error: problem });
  if (PRETEND) {
    await new Promise(done => setTimeout(done, 600)); // like waiting for Claude
    return send(200, pretend(body.request.trim(), body.plan));
  }
  try {
    const started = Date.now();
    const { usage, ...answer } = await askClaude(client, body.request.trim(), body.plan);
    console.log(`"${body.request.trim()}" -> ${answer.actions.length} actions, ${usage.input_tokens} in / ${usage.output_tokens} out, ${Date.now() - started} ms`);
    send(200, answer);
  } catch (err) {
    console.error(err.message);
    send(502, { error: "failed" });
  }
}).listen(PORT, () => console.log(`Ask stand-in ready at http://localhost:${PORT}/ask${PRETEND ? " (pretend mode: no Claude)" : ""}`));
