# Seat Planner

A web app to help couples plan their wedding seating. To be possibly extended to other table planning use cases in the future.

**Live site:** https://tgbridle.github.io/seat-planner
**The planner:** https://tgbridle.github.io/seat-planner/app.html
**A sample wedding to explore:** https://tgbridle.github.io/seat-planner/app.html#sample

## Who it's for

Brides and grooms planning their wedding who want an easy way to arrange guests at tables. Future maybe other personas.

## What it does

- Lay out tables on a floor plan: add several at once, drag them around, change shape and number of seats (type a number, or press + and -), duplicate and remove them. Removing a table with guests on it asks first, and its guests move to the unseated guest list.
- Zoom and pan the floor: pinch on a trackpad or touch screen, Ctrl + mouse wheel, or drag empty floor.
- Seat someone at the end of a rectangular table by dragging them onto the spot that appears at either end. The table keeps its number of seats and the rest re-space along the sides; an end seat stays (empty) when its guest moves away, until you remove it with −. Empty seats can be dragged to an end too. Anyone (or any empty seat) on a rectangular table can be dragged back to a long side or along it, dropped on a person or in a gap; a line shows where they'll land and the others shuffle along as little as possible.
- Add guests, drag them between tables or onto the unseated guest list, and reorder guests and tables in the list. Works with a mouse or a finger.
- Names on the floor plan show the surname under the first name, and only a very long name or surname (over about 12 letters) is shortened with "…".
- The unseated guest list shows how many are still to seat out of everyone (e.g. "4 of 36").
- Removing someone from a table (× or Unseat) moves them to the unseated guest list. To delete guests for good, tap Select at the top of the guest list, tick names and press Delete. Tables have tick boxes there too: Select all ticks everything, and "All guests" and "All tables" let one kind go and the other stay. A warning comes first every time, and Undo brings them back. A plan always keeps one table, so deleting them all leaves a new, empty one.
- Each table in the guest list has a bin that removes it, like the one on the plan, and "Unseat all" to empty it.
- Give guests notes (like "vegetarian") and seating preferences: same table as, different table from, next to, not next to.
- Broken preferences are flagged on the floor and in the list, with one-click fixes.
- Add a guest list by pasting names (or rows from a spreadsheet), or from an Excel, CSV or Numbers file. It finds name, group, table, party, RSVP and notes columns, and can seat everyone automatically.
- Guests can come in groups (like "Family" or "Uni mates") with no fixed template: a two-column spreadsheet of names and groups (headings optional, either column first), or a pasted list with a heading above each group, "Sarah Jones - Uni", "Sarah Jones (Uni)" or "Uni: Sarah, Tom". Each group can then get its own table, named after it, with big groups shared across tables. A list without groups goes on one big table by default; choose more tables and people are shared evenly between them, in list order.
- Set the venue capacity and see how many places are left.
- Keep several events. They save automatically, with undo and redo, and can be backed up to a file and restored.
- Every new event (the first visit, "+", "New event", or deleting the last event) starts with a menu of three ways to begin: your own plan, the sample wedding, or a guest list. Press outside it or Escape to start from the empty plan instead.
- Ask for a change in your own words, like "Split all guests evenly across the tables", "Remove all tables but keep the guests", "Go down to 2 tables" or "Keep Peter away from Ruth". Claude (Anthropic's AI) chooses from a fixed menu of the app's own actions: tables (add, remove, clear, seats, shape, rename), sharing guests out evenly, merging into fewer tables, auto-seating, guests (add, move, swap, seat next to, delete, rename, notes), preferences, venue capacity and the event's name. A preview says exactly what will change before anything does, anything it can't do is explained, and one Undo puts it all back. Sharing out evenly moves as few people as it can and keeps people who should sit together at one table. If a first name could be more than one guest ("Sam" for Sam or Samuel), it asks which one rather than guessing.
- Explore a sample wedding, share a view-only link, and send feedback.
- On phones, "Table plan" and "Guest list" tabs switch between the floor plan and the guest list, each using the whole screen. Adding a table from the guest list keeps you on the list. Adding a guest opens a panel just above the keyboard, over a dimmed screen. To rename a table, tap the pencil (or the name) in its options at the bottom of the screen; the name is edited there, just above the keyboard, so it stays in view.
- A short loading screen shows while the app starts, so a half-built page never appears.

## Current limits

- **Accounts:** plans are saved in the browser on that device, so they don't follow you to another computer. Use "Download a backup" (the person icon) to move them.
- **Sharing:** a share link holds a snapshot of the plan inside the link itself. Later changes need a new link. Notes and seating preferences are private and left out. Inviting editors needs online accounts and is marked "coming soon".
- **Feedback:** the Feedback button stays hidden until a Google Form is connected in `js/feedback.js`.
- **Ask box:** it sends the request and the guests' names and notes to Claude, needs a connection, and has a daily limit per visitor. It can't move tables around the floor plan.

## How it's built

Plain HTML, CSS and JavaScript, with no framework and no build step. For diagrams of how
every piece fits together, see [docs/architecture.md](docs/architecture.md).

| File | What it does |
| --- | --- |
| `index.html` | Landing page |
| `app.html` | The planner page (structure only) |
| `css/app.css` | All the planner's styles |
| `js/util.js` | Small helpers: building elements, icons, menus, dialogs, messages |
| `js/model.js` | What a seating plan is, and basic changes to it |
| `js/geometry.js` | Table sizes, seat positions and neighbours, finding space for new tables |
| `js/rules.js` | Seating preferences: when they're broken, and how to fix them |
| `js/sample.js` | The sample wedding |
| `js/storage.js` | Saving and loading events (the only file that would change for online accounts) |
| `js/store.js` | The open event, undo/redo, and every action you can take |
| `js/viewport.js` | Zooming and panning the floor |
| `js/render.js` | Drawing the tables, the guest list and the conflict warnings |
| `js/interactions.js` | Dragging (mouse and finger), renaming, the guest card |
| `js/picker.js` | The guest search box ("Add guest", choosing preferences) |
| `js/add-tables.js` | Adding several tables at once |
| `js/views.js` | The Table plan and Guest list tabs on phones |
| `js/events-ui.js` | Switching events, backups, the "Saved" indicator |
| `js/import.js` | Importing a guest list from a spreadsheet |
| `js/share.js` | Share links and the view-only mode |
| `js/dialogs.js` | The welcome / starter menu for new events, and the conflicts list |
| `js/feedback.js` | The feedback form (sent to a Google Form) |
| `js/ask-actions.js` | The Ask box's actions: what Claude is told, checking its answer, carrying it out |
| `js/ask.js` | The Ask box itself: the request, the preview, "Do it" |
| `js/main.js` | Starts the app and connects everything |

The scripts load in that order, and each file uses what the files above it define. The spreadsheet reader ([SheetJS](https://sheetjs.com)) is only downloaded when someone imports a file.

`worker/` is the Ask box's server: a small Cloudflare Worker that holds the Claude API key and asks Claude. It has its own README, with the one-time setup.

## Run it locally

Double-click `app.html` to open it in your browser. Importing a spreadsheet needs an internet connection.

## Tests

Automated tests (over 600 checks) live in `tests/`. Run them all with `node tests/run.js`, or
`npm test`. The first time on a computer, run `npm install` and `npx playwright install chromium`.
The app itself still has no build step or dependencies; `package.json` is only for the tests.

- Browser tests drive the app on a phone-sized and a desktop screen, with a finger or the mouse.
- `logic.test.js` checks the app's rules (seating, preferences, imports, share links) without a
  browser, in about a second.
- `old-saves.test.js` opens plans saved, shared and backed up by every earlier version of the app
  (in `tests/fixtures/old-saves`), to make sure nobody's plan is ever lost.
- `node tests/screens.js save`, then `compare` after a change, checks 35 screens pixel by pixel,
  for changes that shouldn't alter how anything looks.

