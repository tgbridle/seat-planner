"use strict";
// The "Ask" box: type a change in your own words ("Split everyone evenly
// across the tables"), see what it will do, then say yes. Claude (through a
// small server of ours that holds the API key) picks the actions; the app
// checks them, shows a preview, and carries them out as one undo step.
// The plan-side work is in ask-actions.js.
//
// The button stays hidden until there's a server to ask: ASK_SERVER.live
// once the Cloudflare Worker is up, or the stand-in on the laptop
// (worker/local.js) when the app is opened from localhost.

const ASK_SERVER = {
  live: "https://seat-planner-ask.tgbprojects.workers.dev/ask",
  local: "http://localhost:8787/ask",
};
const ASK_TIMEOUT = 45000;

const askUrl = () => (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? ASK_SERVER.local : ASK_SERVER.live);
const askReady = () => !!askUrl();

const ASK_EXAMPLES = [
  "Split all guests evenly across the tables",
  "Keep Peter away from Ruth",
  "Go down to 4 tables",
];

let askDraft = "";

function openAskDialog() {
  const body = el("div", "dialog-body ask");
  body.append(
    el("h2", "serif", "Ask for a change"),
    el("p", null, "Say what you'd like in your own words. You'll see exactly what will change before anything does."),
  );
  const box = el("textarea", "input ask-input");
  Object.assign(box, { rows: 3, maxLength: 500, value: askDraft, placeholder: "e.g. Put the Thompsons together on a table near the family" });
  box.setAttribute("aria-label", "What would you like to change?");
  box.addEventListener("input", () => { askDraft = box.value; });
  box.addEventListener("keydown", e => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); send.click(); }
  });

  const examples = el("div", "ask-examples");
  for (const text of ASK_EXAMPLES) {
    examples.append(textButton("chip quick", text, () => { box.value = askDraft = text; box.focus(); }));
  }
  body.append(box, examples,
    el("p", "hint ask-privacy", "To work this out, your request and your guests' names and notes are sent to Claude, Anthropic's AI. Seat Planner doesn't store them."));

  const send = textButton("btn primary", "Ask", async () => {
    const request = box.value.trim();
    if (!request) { box.focus(); return; }
    send.disabled = box.disabled = true;
    send.textContent = "Thinking…";
    const context = askContext(store.plan);
    const answer = await askServer(request, context.text);
    if (!isDialogOpen() || !body.isConnected) return; // closed while waiting
    if (answer.error) {
      send.disabled = box.disabled = false;
      send.textContent = "Ask";
      toast(answer.error);
      box.focus();
      return;
    }
    showAskPreview(request, answer, context.refs);
  });
  openDialog(body, dialogFoot(textButton("btn", "Cancel", closeDialog), send));
  box.focus();
  box.setSelectionRange(box.value.length, box.value.length);
}

// Sends the request. Returns Claude's answer, or { error } in plain words.
async function askServer(request, plan) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), ASK_TIMEOUT);
  try {
    const res = await fetch(askUrl(), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ request, plan }),
      signal: stop.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) return data;
    if (res.status === 429) {
      return { error: data.error === "daily"
        ? "You've reached today's limit for asking. You can still make any change yourself."
        : "That's a lot of requests in a short time. Please wait a minute and try again." };
    }
    if (data.error === "unavailable") return { error: "Asking is switched off for now. You can still make any change yourself." };
    return { error: "Sorry, something went wrong working that out. Please try again." };
  } catch (err) {
    console.warn(err);
    return { error: stop.signal.aborted
      ? "That took too long. Please try again, perhaps with a shorter request."
      : "Sorry, Seat Planner couldn't connect to work that out. Check your connection and try again." };
  } finally {
    clearTimeout(timer);
  }
}

// What will change, in plain words, with "Do it" and "Back".
function showAskPreview(request, answer, refs) {
  const checked = checkAskActions(answer.actions, refs);
  const { dropped } = checked;
  // A first name that could be more than one guest: ask, don't guess.
  const { actions, held, notes: unclear } = holdAmbiguous(store.plan, request, checked.actions);
  const preview = structuredClone(store.plan);
  const before = findConflicts(store.plan).length;
  const results = runAskActions(preview, actions);
  const after = findConflicts(preview).length;
  const doable = results.filter(r => !r.failed);
  const cannot = (Array.isArray(answer.cannot) ? answer.cannot : []).map(t => cleanText(t, 300)).filter(Boolean);

  const body = el("div", "dialog-body ask");
  body.append(el("h2", "serif", doable.length ? "Here's what will change" : "Nothing to change"));
  body.append(el("p", "ask-request", `“${request}”`));
  const reply = cleanText(answer.reply, 300);
  if (reply && doable.length && !held) body.append(el("p", null, reply)); // it may name someone held back

  if (results.length) {
    const list = el("ul", "ask-steps");
    for (const r of results) list.append(el("li", r.failed ? "skipped" : "", r.failed ? `Skipped: ${r.text}` : r.text));
    body.append(list);
  }
  if (doable.length && after > before) {
    body.append(el("p", "ask-warn", `This leaves ${plural(after, "seating conflict")}. You can fix ${after === 1 ? "it" : "them"} afterwards.`));
  }
  const notes = [...unclear, ...cannot];
  if (dropped) notes.push("Part of the answer didn't match your plan, so it's been left out.");
  if (!results.length && !notes.length) notes.push("I couldn't find a change to make from that. Try saying it another way.");
  if (notes.length) {
    const list = el("ul", "ask-cannot");
    for (const n of notes) list.append(el("li", null, n));
    body.append(list);
  }

  const back = textButton("btn", "Back", openAskDialog);
  if (!doable.length) { openDialog(body, dialogFoot(back, textButton("btn primary", "Close", closeDialog))); return; }
  const go = textButton("btn primary", "Do it", () => {
    store.commit(p => {
      for (const key of Object.keys(p)) delete p[key];
      Object.assign(p, preview);
    });
    askDraft = "";
    closeDialog();
    toast(doable.length === 1 ? "Done" : `Done: ${plural(doable.length, "change")}`, { label: "Undo", run: () => store.undo() });
  });
  openDialog(body, dialogFoot(back, go));
  go.focus();
}
