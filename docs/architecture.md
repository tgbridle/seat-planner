# How Seat Planner fits together

A map of every piece, what it does and how they connect. The diagrams draw
themselves when this page is viewed on GitHub.

Keep this page up to date when a piece is added, removed or changes job.

## 1. The big picture

Everything except the Ask box happens inside the visitor's own browser. There's
no database and no accounts: plans are saved on the visitor's device.

**How the app reaches people.** Tom pushes code to GitHub, GitHub Pages serves it,
and from then on it runs in each visitor's own browser.

```mermaid
flowchart LR
  tom["👤 Tom<br/>builds and publishes"]
  repo["GitHub repo<br/>tgbridle/seat-planner<br/>the code and its history"]
  pages["GitHub Pages<br/>serves the app to the web,<br/>1–2 min after a push to main"]
  app["Seat Planner app<br/>in the visitor's browser<br/>does all the planning"]
  saved[("Browser storage<br/>saved events and backups,<br/>stay on that device")]
  friend["👤 Someone with a share link<br/>sees the plan, can't edit"]

  tom -- "git push" --> repo --> pages -- "loads the app" --> app
  app <-- "autosave" --> saved
  app -- "share link: the whole plan<br/>packed into the address" --> friend
```

**The outside services it talks to.** Only when someone uses that feature.

```mermaid
flowchart LR
  app["Seat Planner app<br/>in the visitor's browser"]

  subgraph cloudflare["Cloudflare"]
    worker["Ask server, a Worker<br/>seat-planner-ask.tgbprojects.workers.dev<br/>hides the Claude key, applies limits"]
    kv[("Daily counter<br/>requests per visitor per day")]
  end

  subgraph anthropic["Anthropic"]
    claude["Claude Haiku 5.5<br/>turns a request into app actions"]
    console["Claude Console<br/>Tom's API account:<br/>$5 prepaid, no auto-reload"]
  end

  sheetjs["SheetJS<br/>reads spreadsheets,<br/>downloaded only when importing"]
  form["Google Form<br/>collects feedback,<br/>not connected yet"]
  tom["👤 Tom"]

  app -- "Ask box" --> worker
  worker <--> kv
  worker -- "with the hidden key" --> claude
  claude -. "billed to" .-> console
  tom -- "npx wrangler deploy" --> worker
  app -- "Import" --> sheetjs
  app -- "Feedback" --> form
```

## 2. Inside the app

The browser loads the files in this order, top to bottom. Each file only uses
what the files above it define, so the rules never depend on the screens.
All the scripts are in `js/`.

```mermaid
flowchart TB
  page["<b>1 · The page</b><br/>app.html · css/app.css"]
  core["<b>2 · Core: the rules</b>, no screen needed<br/>util · model · geometry · rules · sample"]
  data["<b>3 · Data: the open event</b><br/>storage · store"]
  floor["<b>4 · Screens: the floor and the guests</b><br/>viewport · render · interactions · picker · add-tables · views"]
  around["<b>5 · Screens: everything around the plan</b><br/>events-ui · import · share · dialogs · feedback"]
  askbox["<b>6 · The Ask box</b><br/>ask-actions · ask"]
  main["<b>7 · Start-up</b><br/>main"]
  page --> core --> data --> floor --> around --> askbox --> main
```

| Layer | File | What it does |
| --- | --- | --- |
| 1 · The page | `app.html` | The page's structure, and the security line saying which servers it may talk to |
| | `css/app.css` | Every style, for desktop and phone |
| 2 · Core | `util.js` | Small helpers: building elements, icons, menus, dialogs, messages |
| | `model.js` | What a plan is (tables, seats, guests) and basic changes to it |
| | `geometry.js` | Table sizes, seat positions and neighbours, finding space for new tables |
| | `rules.js` | Seating preferences: when they're broken, and how to fix them |
| | `sample.js` | The sample wedding |
| 3 · Data | `storage.js` | Saving and loading events in browser storage (the only file that would change for online accounts) |
| | `store.js` | The open event, undo/redo, and every action you can take |
| 4 · Floor and guests | `viewport.js` | Zooming and panning the floor |
| | `render.js` | Drawing the tables, the guest list and the conflict warnings |
| | `interactions.js` | Dragging with the mouse or a finger, renaming, the guest card |
| | `picker.js` | The guest search box ("Add guest", choosing preferences) |
| | `add-tables.js` | Adding several tables at once |
| | `views.js` | The Table plan and Guest list tabs on phones |
| 5 · Around the plan | `events-ui.js` | Switching events, backups, the "Saved" indicator |
| | `import.js` | Importing a guest list from a spreadsheet |
| | `share.js` | Share links and the view-only mode |
| | `dialogs.js` | The starter menu for new events, and the conflicts list |
| | `feedback.js` | The feedback form (sends to a Google Form once connected) |
| 6 · Ask box | `ask-actions.js` | The menu of 20 actions Claude can choose from, checking its answer, asking "which Sam?", carrying it out |
| | `ask.js` | The request box, the preview, "Do it" |
| 7 · Start-up | `main.js` | Starts the app and connects everything |

## 3. What happens when someone uses the Ask box

Claude never changes the plan itself. It picks from a fixed menu of the app's
own actions, the app checks the answer, and the person sees a preview first.

```mermaid
sequenceDiagram
  actor V as Visitor
  participant A as App (ask.js, ask-actions.js)
  participant W as Ask server (Cloudflare)
  participant C as Claude Haiku 5.5

  V->>A: types "Split all guests evenly"
  A->>W: the request + the plan as text<br/>(names, tables, preferences)
  W->>W: from Tom's site? under 6 a minute<br/>and 40 a day for this visitor?
  W->>C: the instructions + the request,<br/>with the hidden key
  C-->>W: a list of actions from the menu
  W-->>A: the actions, in the app's own format
  A->>A: checks every action is allowed,<br/>holds back unclear names ("which Sam?"),<br/>tries them on a copy of the plan
  A-->>V: preview: exactly what will change
  V->>A: presses "Do it"
  A->>A: applies it as one step,<br/>so one Undo puts it all back
```

## 4. The pieces outside the app

| Piece | Where | What it does |
| --- | --- | --- |
| `worker/src/index.js` | Cloudflare | The Ask server's front door: only answers Tom's site, applies the per-minute and per-day limits, passes the request on |
| `worker/src/ask.js` | Cloudflare | Claude's instructions, and the menu of actions it must answer with. Must match `js/ask-actions.js` |
| `worker/wrangler.toml` | Repo | The Ask server's settings: its name, limits and daily counter |
| `worker/local.js` | Laptop | A stand-in Ask server at localhost:8787. `--pretend` answers without Claude, for free |
| `worker/eval/` | Laptop | The accuracy test: 41 requests with the right answers, run against the real Claude (about 2p, or 5p with `--runs 3`) |
| `tests/` | Laptop or cloud session | The automated tests: browser tests on phone and desktop, logic tests, old-saves checks, screen comparisons. `node tests/run.js` runs them all |
| `tests/fixtures/old-saves/` | Repo | Plans saved by every earlier version, to prove they still open |
| `CLAUDE.md` | Repo | How Claude should work on this project, read at the start of every session |
| `README.md` | Repo | What the app does, and a list of every file |
| Notion Build Notes | Notion | The log: one entry per change, newest first |
| Notion Seat Planner page | Notion | What's built, known limits, and what's next |

## 5. What's kept where

| What | Where it lives | Who can see it |
| --- | --- | --- |
| A visitor's events and backups | Their own browser storage | Only them, on that device |
| A shared plan | Packed into the share link's address, after the `#` | Anyone with the link. It's never sent to a server |
| Ask box requests | Sent through Cloudflare to Claude for that one answer | Seat Planner keeps no copy; Anthropic's own data rules apply. The daily counter keeps only a number per visitor |
| The Claude API key | A Cloudflare secret | Nobody: not the code, the repo or the chat |
| The code | GitHub, public | Anyone |
