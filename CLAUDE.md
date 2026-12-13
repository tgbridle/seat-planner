# Seat Planner: working notes for Claude

Plain HTML, CSS and JavaScript, no build step, hosted on GitHub Pages from `main`
(https://tgbridle.github.io/seat-planner). See README.md for what each file does.

## Bug and enhancement workflow

Tom often sends bugs and enhancement ideas from his phone (e.g. on the train), usually in a
sentence or two. When a message reports a bug or asks for an enhancement, follow the steps below
without stopping to ask, unless the request is genuinely ambiguous.

**Size up enhancements first.** A small or clearly described enhancement (a new option, a tweak
to how something looks or behaves, a missing shortcut) goes straight through the steps. A large
one (a new feature area, a change to how plans are saved or shared, anything that changes the data
format of saved events or backups) or one with a real design choice: reply first with a short plan
(what it will do, how it will look, what it touches) and one question if needed, then wait for
Tom's go-ahead before building.

1. **Understand it.** Start the local server with `preview_start` name `seat-planner`
   (http://localhost:8080/app.html; `#sample` loads the sample wedding).
   - Bug: reproduce it in the built-in browser. If it can't be reproduced, say so and ask before
     changing anything.
   - Enhancement: look at how the related part of the app works today so the new behaviour fits in.
2. **Build it** in the smallest sensible change. Keep the existing style and look; no new
   frameworks or build steps. Enhancements must work on phones too (finger dragging, pull-up
   panel), and saved events, backups and share links made before the change must still open.
3. **Test.** Confirm it in the browser on desktop and on the mobile preset (`resize_window`
   preset `mobile`, then back to `desktop`). Check the console for errors. Then run the automated
   tests with `node tests/run.js` (all of them, before every push; `node tests/run.js import` runs
   just the files matching "import"). Every one must pass. Add checks for the change to the most
   fitting `tests/*.test.js` file, or a new one: a bug fix gets a check that fails without the fix.
   Tests print `PASS`/`FAIL` lines, use `tests/common.js` for opening the app, phone and desktop
   screens and finger or mouse drags, and save any screenshots to `tests/output/` (not in git).
   For touch gestures, also test a near miss and a zoomed-out view, not just the exact centre.
4. **Report the local link**: http://localhost:8080/app.html (plus a screenshot, since Tom may be
   away from the PC and can't open localhost from his phone).
5. **Commit and push straight to `main`** (Tom's standing instruction: no branch or PR for these).
   Clear commit message describing the user-facing change. Pages redeploys in a minute or two;
   give the live link https://tgbridle.github.io/seat-planner/app.html.
   Commit as Tom, so the work counts on his GitHub activity graph: before the first commit of a
   session run `git config user.name tgbridle` and `git config user.email tgbridle@outlook.com`
   (in this repo only), and keep Claude as co-author with a `Co-Authored-By:` line.
   Check with `git log -1 --format='%an <%ae>'` that the author is tgbridle.
6. **Log it in Notion** at the top of the Build Notes page
   (https://app.notion.com/p/42efc3e84e27816db6e7f072ba605465), newest first, under the intro and
   template, using its template:
   > **[Date]: [short title]**
   > Decision or learning: what was broken or added, and what changed
   > Why: the cause (bug) or the reason for it (enhancement)
   > What I'd do differently: a short lesson, if any
   Include the commit link (https://github.com/tgbridle/seat-planner/commit/<sha>).
7. **Enhancements only:** update README.md's "What it does" list and the "What's built" list on
   the Notion Seat Planner page (https://app.notion.com/p/42efc3e84e27816c8347d68dead9994f), and
   the "Known limits" sections if a limit is lifted. Not needed for plain bug fixes.

**In a cloud session** (no built-in browser, PC may be off): serve the folder with
`python -m http.server 8080` and test with whatever headless browser is available (e.g. Playwright);
if none, say what couldn't be tested. `node tests/run.js` starts its own server. Playwright is
usually already installed there; don't `npm install` it again if `require('playwright')` works. Skip the localhost link and give the live link once Pages
has redeployed. If the Notion connector isn't available, say so and include the log entry text in
the reply so Tom can paste it.

Finish with a short reply: what was wrong or added, what changed, commit link, live link,
Notion link.
