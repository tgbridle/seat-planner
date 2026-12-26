# The Ask box's server

The "Ask for a change" box in the planner sends what you type, plus the plan
as text, to this small server. The server asks Claude (Claude Haiku 5.5) to
choose actions from a fixed menu, and sends them back. The app checks them,
shows a preview and carries them out only if you say yes.

It runs as a **Cloudflare Worker**, so the Claude API key lives in
Cloudflare as a secret and never appears in this public repo or in anyone's
browser.

| File | What it does |
| --- | --- |
| `src/ask.js` | The instructions for Claude, and the menu of actions it must answer with |
| `src/index.js` | The Worker: only answers the Seat Planner site, limits requests per visitor, calls Claude |
| `local.js` | A stand-in for the laptop, at http://localhost:8787/ask (`--pretend` answers without Claude) |
| `eval/commands.js` | 41 requests for the sample wedding, each with a check of the right result |
| `eval/run.js` | Runs them against the real Claude and prints a score |
| `wrangler.toml` | Cloudflare settings: name, per-minute limit, daily limit |

## Cost, and the limits on it

Each request costs about $0.0005 (Haiku 5.5: $0.10 per million tokens in,
$0.50 out; a request is about 3,000 in and 300 out). The limits:

1. **Prepaid credit with auto-reload off.** When it runs out, the box says
   asking is switched off for now. This is the real ceiling: $5 is the most
   you can lose.
2. Only the Seat Planner site (and the laptop copy) can use the server.
3. Each visitor can ask 6 times a minute and, once the daily counter is set
   up (step 5), 40 times a day.
4. Requests are capped at 500 characters, and answers at 4,000 tokens.

## One-time setup

You do these yourself: they need your accounts. Never paste a key or
password into a chat.

1. **Claude Console:** sign in at https://platform.claude.com, add $5 of
   credit under Billing, and make sure **auto-reload is off**. Then create
   an API key under API keys, named "seat-planner-ask". Keep that page
   open: the key is shown once.
2. **Cloudflare:** create a free account at https://dash.cloudflare.com.
3. In a terminal, in this folder (`worker`):
   ```
   npm install
   npx wrangler login
   ```
   The second opens a browser to sign in to Cloudflare and allow Wrangler.
4. Store the key as a secret (paste it when asked; it isn't shown):
   ```
   npx wrangler secret put ANTHROPIC_API_KEY
   ```
5. The daily limit's counter:
   ```
   npx wrangler kv namespace create ASK_COUNTS
   ```
   Copy the id it prints into `wrangler.toml` where it says, and remove the
   `#` signs from those three lines.
6. Publish:
   ```
   npx wrangler deploy
   ```
   It prints the address, like `https://seat-planner-ask.<name>.workers.dev`.
7. Put that address (with `/ask` on the end) in `ASK_SERVER.live` at the top
   of `js/ask.js`, and swap `https://*.workers.dev` in `app.html`'s security
   line for the same address without `/ask`. Push, and the Ask box appears
   on the live site. (Or ask Claude to do this step.)

## On the laptop

- `node local.js --pretend`: try the screens with scripted answers. Free.
- `node local.js`: the real Claude, with your own credentials on this
  computer (`ant auth login`, or `ANTHROPIC_API_KEY`).
- `node eval/run.js`: the command test set, about 2p a run (add `--runs 3` to try each request 3 times, about 5p, for a steadier score). Run it after
  changing the instructions in `src/ask.js`, and keep the score in the Notion
  build notes. Without credentials on this computer, run
  `powershell -ExecutionPolicy Bypass -File eval\run-with-key.ps1` instead:
  it asks for the key with the typing hidden and forgets it afterwards.
- After changing anything in `src/`, publish again with `npx wrangler deploy`.

## Where it lives

Published at https://seat-planner-ask.tgbprojects.workers.dev (the app
calls `/ask` there). Logs while it runs: `npx wrangler tail`.

Opened from localhost, the app always uses the laptop stand-in at
http://localhost:8787/ask.
