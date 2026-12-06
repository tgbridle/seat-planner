# Seat Planner: working notes for Claude

Plain HTML, CSS and JavaScript, no build step, hosted on GitHub Pages from `main`
(https://tgbridle.github.io/seat-planner). See README.md for what each file does.

## Bug report workflow

Tom often reports bugs from his phone (e.g. on the train), usually in a sentence or two.
When a message reports a bug or asks for a small change, do all of this without stopping to ask,
unless the report is genuinely ambiguous:

1. **Reproduce.** Start the local server with `preview_start` name `seat-planner`
   (http://localhost:8080/app.html; `#sample` loads the sample wedding). Reproduce the bug in the
   built-in browser. If it can't be reproduced, say so and ask before changing anything.
2. **Fix** in the smallest sensible change. Keep the existing style; no new frameworks or build steps.
3. **Test.** Confirm the fix in the browser on desktop and on the mobile preset (`resize_window`
   preset `mobile`, then back to `desktop`). Check the console for errors. Re-check the areas the
   change touches (drag and drop, autosave, undo/redo, phone panel) so nothing else breaks.
4. **Report the local link**: http://localhost:8080/app.html (plus a screenshot, since Tom may be
   away from the PC and can't open localhost from his phone).
5. **Commit and push straight to `main`** (Tom's standing instruction: no branch or PR for these).
   Clear commit message describing the user-facing fix. Pages redeploys in a minute or two;
   give the live link https://tgbridle.github.io/seat-planner/app.html.
6. **Log it in Notion** at the top of the Build Notes page
   (https://app.notion.com/p/42efc3e84e27816db6e7f072ba605465), newest first, under the intro and
   template, using its template:
   > **[Date]: [short title]**
   > Decision or learning: what was broken and what changed
   > Why: the cause
   > What I'd do differently: a short lesson, if any
   Include the commit link (https://github.com/tgbridle/seat-planner/commit/<sha>).
7. Also update README.md (and the "What's built" list on the Notion Seat Planner page) only if
   the change adds or alters a feature, not for plain bug fixes.

**In a cloud session** (no built-in browser, PC may be off): serve the folder with
`python -m http.server 8080` and test with whatever headless browser is available (e.g. Playwright);
if none, say what couldn't be tested. Skip the localhost link and give the live link once Pages
has redeployed. If the Notion connector isn't available, say so and include the log entry text in
the reply so Tom can paste it.

Finish with a short reply: what was wrong, what changed, commit link, live link, Notion link.
