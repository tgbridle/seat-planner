# Seat Planner: working notes for Claude

Plain HTML, CSS and JavaScript, no build step, hosted on GitHub Pages from `main`
(https://tgbridle.github.io/seat-planner). See README.md for what each file does.

Tom works on this from three places, and the same rules apply in all of them:
- **Phone:** cloud sessions in the Claude app, often a sentence or two sent from the train.
- **Laptop, Claude desktop app (Code):** has a built-in browser for trying the app.
- **Laptop, VS Code:** where Tom reads or edits code himself.

## Every session

- **Start from the latest code.** Before changing anything, run `git pull origin main`. Tom moves
  between phone and laptop, so a session's copy may be behind. If the pull clashes with local
  changes, stop and tell Tom what's different rather than overwriting anything.
- **Catch up on recent work.** Tom changes things from his phone as well as the laptop, so don't
  rely on anything kept on one computer (such as Claude's local memory) to know what's been done.
  After pulling, read the last 10 or so commits (`git log --oneline -10`). If the request builds
  on recent work, also skim the newest entries on the Notion Build Notes page (step 6). Open items
  and what's next live in the "Next" section of the Notion Seat Planner page (step 7); update it
  when something there is done or a new open item comes up.
- **Every change pushed to `main` gets a Notion log entry** (step 6), whatever it is and wherever
  the session runs: bug fixes, enhancements, tweaks Tom makes himself and asks you to commit,
  tests, docs, CLAUDE.md. One entry per request, however many commits it took. No exceptions,
  and don't wait to be asked.
- **Answers that change nothing** (questions, explanations, plans, opinions) need no commit and
  no Notion entry, unless Tom asks for one.
- **One session per piece of work.** If a new request is unrelated to the session's earlier
  work, it's fine to carry on, but suggest a fresh session when the conversation has grown long.

## Making a change

When a message reports a bug or asks for a change, follow these steps without stopping to ask,
unless the request is genuinely ambiguous.

**Size up enhancements first.** A small or clearly described enhancement (a new option, a tweak
to how something looks or behaves, a missing shortcut) goes straight through the steps. A large
one (a new feature area, a change to how plans are saved or shared, anything that changes the data
format of saved events or backups) or one with a real design choice: reply first with a short plan
(what it will do, how it will look, what it touches) and one question if needed, then wait for
Tom's go-ahead before building.

1. **Understand it.** Open the app (see "Where you're running" below for how):
   http://localhost:8080/app.html, with `#sample` for the sample wedding.
   - Bug: reproduce it first. If it can't be reproduced, say so and ask before changing anything.
     For touch or drag bugs, recreate Tom's exact situation (screen size, zoom, what he dragged
     where) and list every way someone might do the gesture, not just the one reported.
   - Enhancement: look at how the related part of the app works today so the new behaviour fits in.
2. **Build it** in the smallest sensible change. Keep the existing style and look; no new
   frameworks or build steps. Changes must work on phones too (finger dragging, the Table plan and
   Guest list tabs), and saved events, backups and share links made before the change must still
   open.
3. **Test.**
   - Check it on desktop and phone sizes, with no console errors. Re-check the areas the change
     touches (drag and drop, autosave, undo/redo, phone layout) so nothing else breaks.
   - Run the automated tests with `node tests/run.js` (all of them, before every push;
     `node tests/run.js import` runs just the files matching "import"). Every one must pass.
   - Add checks for the change to the most fitting `tests/*.test.js` file, or a new one. A bug fix
     gets a check that fails without the fix.
   - Tests print `PASS`/`FAIL` lines. They use `tests/common.js` to open the app, switch between
     phone and desktop screens, and drag with a finger or the mouse. Screenshots go in
     `tests/output/`, which isn't saved to git.
   - Rules that don't need a screen (seating moves, preferences, import parsing, share links,
     checking saved plans) are tested in `tests/logic.test.js`, which loads the app's own files
     into Node via `tests/app-logic.js` and runs in about a second. Prefer it for logic.
   - For touch gestures, also test a near miss and a zoomed-out view, not just the exact centre.
   - **Changing how plans are saved, shared or backed up:** `tests/old-saves.test.js` checks that
     plans from every earlier version still open, using the files in `tests/fixtures/old-saves`.
     Before changing the format, add the current version to `VERSIONS` in
     `tests/fixtures/capture-old-saves.js` and run `node tests/fixtures/capture-old-saves.js <commit>`
     to capture it, so it's protected from then on.
   - **Changes that shouldn't alter how anything looks** (tidying or moving code): run
     `node tests/screens.js save` before starting and `node tests/screens.js compare` after. It
     compares 35 screens on phone and desktop pixel by pixel; every one must be the same.
4. **Show it.** Give the local link where Tom can open it (desktop sessions:
   http://localhost:8080/app.html), plus screenshots, since he may be away from the PC.
5. **Commit and push straight to `main`** (Tom's standing instruction: no branch or PR for these).
   - Write a clear commit message describing the user-facing change. Pages redeploys in a minute
     or two; give the live link https://tgbridle.github.io/seat-planner/app.html.
   - Commit as Tom, so the work counts on his GitHub activity graph. Before the first commit of a
     session, run `git config user.name tgbridle` and `git config user.email tgbridle@outlook.com`
     (in this repo only).
   - Keep Claude as co-author with a `Co-Authored-By:` line.
   - Check with `git log -1 --format='%an <%ae>'` that the author is tgbridle.
6. **Log it in Notion** at the top of the Build Notes page
   (https://app.notion.com/p/42efc3e84e27816db6e7f072ba605465), newest first, under the intro,
   template and any pinned notes. Use its template, with "(Seat Planner)" after the title:
   > **[Date, e.g. 13 Dec 2026]: [short title] (Seat Planner)**
   > Decision or learning: what was broken or added, and what changed
   > Why: the cause (bug) or the reason for it (enhancement)
   > What I'd do differently: a short lesson, if any
   - Include the commit link (https://github.com/tgbridle/seat-planner/commit/<sha>).
   - Start bug fixes' titles with "Fix:".
   - If the change came from someone's feedback, say who and when, as Tom described them.
7. **Enhancements only:** update README.md's "What it does" list and the "What's built" list on
   the Notion Seat Planner page (https://app.notion.com/p/42efc3e84e27816c8347d68dead9994f), and
   the "Known limits" sections if a limit is lifted. Not needed for plain bug fixes.
   **Any change that adds, removes or re-jobs a file or service** (bug fix or not): update
   `docs/architecture.md`, the diagrams of how every piece fits together.

Finish with a short reply in the same shape every time:
- what was wrong or added
- what changed
- what was tested, and what couldn't be
- the commit link, the live link and the Notion link

## The Ask box's server (`worker/`)

The Ask box sends requests to a Cloudflare Worker (`worker/`, see its README), not to GitHub
Pages. Pushing to `main` doesn't update it.
- **After changing anything in `worker/src/`,** publish it from `worker/` with
  `npx wrangler deploy` (laptop only: it needs Tom's Cloudflare sign-in), and say so in the reply.
  Cloud sessions can't publish: push the change and tell Tom it's waiting to be published, so
  GitHub and the live server don't quietly differ.
- **Changes to what the app expects from Claude** (the actions in `js/ask-actions.js`) must match
  `worker/src/ask.js`. `node tests/run.js` checks both without calling Claude.
- **The accuracy test** (`worker/eval/run.js`, 41 requests) calls the real Claude: about 2p a run,
  or 5p with `--runs 3`. Run it after changing Claude's instructions, but ask Tom first: it spends
  his credit and needs his key, which he types into
  `powershell -ExecutionPolicy Bypass -File eval\run-with-key.ps1` himself. Never ask for the key
  in chat. Put the score in the Notion entry.
- Claude's answers vary between runs, so judge a change on `--runs 3`, not on one run. A rule that
  must always hold (like asking "which Sam?") belongs in the app's code, not only in the
  instructions.

## Where you're running

- **Claude desktop app:** start the local server with `preview_start` name `seat-planner`. Use
  the built-in browser to reproduce and check: `resize_window` preset `mobile`, then back to
  `desktop`.
- **VS Code (no built-in browser):** start the server with `python -m http.server 8080` in the
  background, check with the automated tests and Playwright screenshots, and ask Tom to look at
  http://localhost:8080/app.html in his own browser for anything visual.
- **Cloud session (phone, PC may be off):** serve the folder with `python -m http.server 8080` and
  test with Playwright. `node tests/run.js` starts its own server. Playwright is usually already
  installed; don't `npm install` it again if `require('playwright')` works. Skip the localhost
  link and give the live link once Pages has redeployed. Also push to the session's own branch
  if the session was given one.
- **If the Notion connector isn't available** anywhere: say so and put the full log entry text in
  the reply so Tom can paste it. Never skip the entry silently.
- **First time on a computer:** if `require('playwright')` fails, run `npm install` and
  `npx playwright install chromium` once.
