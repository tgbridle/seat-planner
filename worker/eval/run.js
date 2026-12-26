// Tries every request in commands.js on the sample wedding with the real
// Claude, carries out its answer the way the app would, and checks the
// result. Prints a score, and what went wrong for any that failed.
//
//   cd worker
//   node eval/run.js            all of them (about 2p)
//   node eval/run.js Clarke     only requests containing "Clarke"
//
// Uses your Claude credentials on this computer (`ant auth login`, or
// ANTHROPIC_API_KEY). Results are also saved to tests/output/ask-eval.json.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import Anthropic from "@anthropic-ai/sdk";
import { askClaude, MODEL, EFFORT } from "../src/ask.js";
import { COMMANDS } from "./commands.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const { loadApp } = require(path.join(here, "..", "..", "tests", "app-logic.js"));

// Haiku 5.5 prices, dollars per million tokens
const PRICE = { in: 0.10, out: 0.50 };

// The sample wedding, and Claude's answer carried out on it, with helpers
// for the checks in commands.js.
export function outcome(app, before, answer, refs, request = "") {
  const plan = structuredClone(before);
  const checked = app.checkAskActions(answer.actions, refs);
  const { dropped } = checked;
  // As in the app: names that could be more than one guest are held back.
  const { actions, notes } = app.holdAmbiguous(before, request, checked.actions);
  const results = app.runAskActions(plan, actions);
  const guest = name => app.allGuests(plan).find(g => g.name === name) || null;
  const idOf = name => (guest(name) || {}).id;
  return {
    plan, before, actions, dropped, results,
    cannot: [...notes, ...(answer.cannot || [])],
    types: actions.map(a => a.type),
    declined: actions.length === 0 && notes.length + (answer.cannot || []).length > 0,
    guest,
    table: name => plan.tables.find(t => t.name === name) || null,
    at: name => { const found = guest(name) && app.locateGuest(plan, idOf(name)); return found && found.table ? found.table.name : null; },
    rule: (type, a, b) => plan.rules.some(r => r.type === type && [r.a, r.b].sort().join() === [idOf(a), idOf(b)].sort().join()),
    sizes: plan.tables.map(t => app.guestsOf(t).length),
    everyone: app.allGuests(plan).length,
  };
}

export function samplePlan() {
  const app = loadApp();
  app.store.init();
  app.store.createSampleEvent();
  return { app, plan: app.store.plan };
}

// node eval/run.js [words] [--runs N]: only the requests containing the
// words; each one N times (default 1), since Claude's answers vary a little.
async function main() {
  const args = process.argv.slice(2);
  const at = args.indexOf("--runs");
  const runs = at === -1 ? 1 : Math.max(1, Number(args[at + 1]) || 1);
  const only = args.filter((a, i) => i !== at && i !== at + 1).join(" ");
  const cases = COMMANDS.filter(c => c.request.toLowerCase().includes(only.toLowerCase()));
  const client = new Anthropic();
  const log = [];
  let passed = 0, tokensIn = 0, tokensOut = 0;
  console.log(`${cases.length} requests${runs > 1 ? `, each ${runs} times` : ""}, ${MODEL} at ${EFFORT} effort\n`);

  for (const c of cases) {
    let right = 0, firstMiss = null, seconds = 0;
    for (let run = 0; run < runs; run++) {
      const { app, plan } = samplePlan();
      const context = app.askContext(plan);
      const started = Date.now();
      let answer, r, pass = false, error = null;
      try {
        answer = await askClaude(client, c.request, context.text);
        tokensIn += answer.usage.input_tokens + (answer.usage.cache_read_input_tokens || 0) + (answer.usage.cache_creation_input_tokens || 0);
        tokensOut += answer.usage.output_tokens;
        r = outcome(app, plan, answer, context.refs, c.request);
        pass = !r.dropped && !!c.check(r);
      } catch (err) {
        error = err.message;
      }
      seconds += (Date.now() - started) / 1000;
      if (pass) right++; else if (!firstMiss) firstMiss = { error, r };
      log.push({ request: c.request, run: run + 1, pass, error, seconds: Number(((Date.now() - started) / 1000).toFixed(1)), answer });
    }
    passed += right;
    const score = runs > 1 ? ` ${right}/${runs}` : "";
    console.log(`${right === runs ? "PASS" : "FAIL"}${score} ${c.request} (${(seconds / runs).toFixed(1)}s)`);
    if (firstMiss) {
      const { error, r } = firstMiss;
      if (error) console.log(`     error: ${error}`);
      if (r) {
        for (const x of r.results) console.log(`     ${x.failed ? "skipped" : "did"}: ${x.text}`);
        for (const x of r.cannot) console.log(`     can't: ${x}`);
        if (r.dropped) console.log(`     ${r.dropped} action(s) didn't match the plan`);
      }
    }
  }

  const total = cases.length * runs;
  const cost = (tokensIn * PRICE.in + tokensOut * PRICE.out) / 1e6;
  console.log(`\n${passed}/${total} right (${Math.round(100 * passed / total)}%). ${tokensIn} tokens in, ${tokensOut} out: about $${cost.toFixed(4)} for this run.`);
  const out = path.join(here, "..", "..", "tests", "output");
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, "ask-eval.json"), JSON.stringify({ model: MODEL, effort: EFFORT, runs, passed, total, log }, null, 2));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main();
