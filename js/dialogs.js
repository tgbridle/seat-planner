"use strict";
// The welcome / starter menu for new events, and the list of seating
// conflicts with one-click fixes.

// ----- Welcome / starter menu -----
// Shown whenever a new, empty event starts: on a first visit, after "+" or
// "New event", and when deleting the last event leaves a fresh one. Three
// ways to begin: your own plan, the sample, or a guest list. Pressing
// outside it, or Escape, closes it and leaves the empty event to fill in.

function showWelcome({ firstVisit = false } = {}) {
  const startedId = store.eventId;
  const body = el("div", "dialog-body welcome");
  body.append(
    el("h2", "serif", firstVisit ? "Welcome to Seat Planner" : "Start your new event"),
    el("p", null, firstVisit
      ? "Arrange your guests around tables, note who should (and shouldn't) sit together, and we'll flag anything that clashes."
      : "How would you like to begin? You can also close this and start from the empty plan."),
  );
  const choices = el("div", "welcome-choices");
  const choice = (icon, title, detail, run) => {
    const b = el("button", "welcome-choice");
    b.type = "button";
    b.innerHTML = icon;
    const text = el("span");
    text.append(el("strong", null, title), el("span", null, detail));
    b.append(text);
    b.addEventListener("click", () => { closeDialog(); run(); });
    return b;
  };
  // The sample is an event of its own, so it takes the place of the empty
  // one just made, rather than leaving an "Untitled event" behind.
  const sampleInstead = () => {
    const unused = store.eventId === startedId && !store.canUndo;
    openSample();
    if (unused) store.deleteEvent(startedId);
  };
  choices.append(
    choice(ICONS.plus, "Start my plan", "One table to begin with. Add guests and tables as you go.", () => editEventName()),
    choice(ICONS.sparkle, "Explore a sample wedding", "36 guests, five tables and a seating clash to fix.", sampleInstead),
    choice(ICONS.upload, "Add my guest list", "Paste the names, or use a spreadsheet.", startImport),
  );
  body.append(choices, el("p", "hint", "Everything saves automatically in this browser."));
  openDialog(body);
  choices.firstChild.focus();
}

function openSample() {
  store.createSampleEvent();
  toast("Sample wedding added");
}

// ----- Auto-seating the unseated list -----

function autoSeat() {
  const p = store.plan;
  const free = p.tables.reduce((n, t) => n + freeSeats(t), 0);
  if (!free) { needMoreTables(p.unseated.length, 0); return; }
  const { seated, left } = autoSeatUnseated();
  if (left) needMoreTables(left, seated);
  else toast(`Seated ${plural(seated, "guest")}`, { label: "Undo", run: () => store.undo() });
}

// Not enough free seats: say so, and point at the "Add table" button.
function needMoreTables(left, seated) {
  flashAddTable();
  const start = seated ? `Seated ${seated}. ` : "";
  toast(`${start}${plural(left, "guest")} still ${left === 1 ? "needs" : "need"} a seat. Add more tables first.`,
    { label: "Add tables", run: () => { views.show("plan"); addTablesMenu.open(); } });
}

// Makes the "Add table" button pulse for a few seconds.
function flashAddTable() {
  views.show("plan"); // on phones, switch to the table plan so it's visible
  const button = document.querySelector(".add-table");
  button.classList.remove("attention");
  void button.offsetWidth; // restart the animation if it's already running
  button.classList.add("attention");
  setTimeout(() => button.classList.remove("attention"), 4000);
}

// ----- Seating conflicts -----
// All of them, or (tapping a table's warning badge) just that table's,
// with a link to the rest.

function openConflictsDialog(tableId = null) {
  const all = findConflicts(store.plan);
  const here = c => c.a.table.id === tableId || c.b.table.id === tableId;
  const conflicts = tableId ? all.filter(here) : all;
  const table = tableId && findTable(store.plan, tableId);
  const body = el("div", "dialog-body");
  const title = conflicts.length ? plural(conflicts.length, "seating conflict") : "No seating conflicts";
  body.append(el("h2", "serif", table ? `${title} at ${table.name}` : title));

  if (!conflicts.length) {
    body.append(el("p", null, table ? `Everyone's seating preferences at ${table.name} are met.` : "Everyone's seating preferences are met."));
  } else {
    body.append(el("p", null, "This isn't how your guests' seating preferences say it should be. Pick a fix, or show the table to sort it yourself."));
    const list = el("ul", "conflict-list");
    for (const conflict of conflicts) {
      const item = el("li", "conflict-item");
      const fixes = el("div", "conflict-fixes");
      for (const fix of conflictFixes(conflict)) {
        fixes.append(textButton("btn small" + (fix.label.startsWith("Remove") ? " quiet" : ""), fix.label, () => {
          fix.run();
          openConflictsDialog(tableId); // refresh: the fix may have solved or caused others
        }));
      }
      fixes.append(textButton("btn small quiet", "Show me", () => {
        closeDialog();
        focusTable(conflict.a.table.id);
      }));
      item.append(el("p", "conflict-text", describeConflict(conflict)), fixes);
      list.append(item);
    }
    body.append(list);
  }
  // From one table's badge: a way to see the rest.
  const others = all.length - conflicts.length;
  if (tableId && others > 0) {
    body.append(textButton("link-btn see-all", `See all ${plural(all.length, "conflict")}`, () => openConflictsDialog()));
  }
  openDialog(body, dialogFoot(textButton("btn primary", "Done", closeDialog)));
}

// ----- The full guest list -----
// Everyone, with their table and notes: searchable, filterable, sortable,
// and downloadable as a spreadsheet (handy for the venue or caterer).

function openGuestListDialog() {
  const p = store.plan;
  const everyone = allGuests(p).map(guest => {
    const found = locateGuest(p, guest.id);
    return { guest, table: found.table, conflict: ui.marks.guests.has(guest.id) };
  });
  const seatedCount = everyone.filter(e => e.table).length;
  const view = { query: "", filter: "all", sort: "table" };

  const body = el("div", "dialog-body");
  body.append(
    el("h2", "serif", "Guest list"),
    el("p", null, `${plural(everyone.length, "guest")} · ${seatedCount} seated · ${everyone.length - seatedCount} unseated`),
  );

  const controls = el("div", "gl-controls");
  const search = el("input", "input");
  Object.assign(search, { type: "search", placeholder: "Search names or notes" });
  search.setAttribute("aria-label", "Search guests");
  search.addEventListener("input", () => { view.query = search.value.trim().toLowerCase(); fill(); });
  const filters = el("div", "gl-filters");
  filters.setAttribute("role", "group");
  for (const [value, label] of [["all", "All"], ["seated", "Seated"], ["unseated", "Unseated"]]) {
    const b = textButton("chip quick", label, () => { view.filter = value; fill(); });
    b.dataset.value = value;
    filters.append(b);
  }
  const sort = el("select", "input gl-sort");
  sort.setAttribute("aria-label", "Sort by");
  for (const [value, label] of [["table", "Sort by table"], ["name", "Sort by name"]]) {
    const o = el("option", null, label);
    o.value = value;
    sort.append(o);
  }
  sort.addEventListener("change", () => { view.sort = sort.value; fill(); });
  controls.append(search, filters, sort);

  const tableWrap = el("div", "gl-wrap");
  const grid = el("table", "gl-table");
  const thead = el("thead");
  const headRow = el("tr");
  for (const h of ["Name", "Table", "Notes"]) headRow.append(el("th", null, h));
  thead.append(headRow);
  const tbody = el("tbody");
  grid.append(thead, tbody);
  tableWrap.append(grid);
  const empty = el("p", "hint gl-empty", "No one matches.");
  body.append(controls, tableWrap, empty);

  const tableOrder = new Map(p.tables.map((t, i) => [t.id, i]));
  function fill() {
    filters.querySelectorAll("button").forEach(b => b.classList.toggle("active", b.dataset.value === view.filter));
    const rows = everyone
      .filter(e => view.filter === "all" || (view.filter === "seated") === !!e.table)
      .filter(e => !view.query || e.guest.name.toLowerCase().includes(view.query) || (e.guest.note || "").toLowerCase().includes(view.query))
      .sort((a, b) => view.sort === "name"
        ? naturalSort(a.guest.name, b.guest.name)
        : (a.table ? tableOrder.get(a.table.id) : -1) - (b.table ? tableOrder.get(b.table.id) : -1));
    tbody.replaceChildren(...rows.map(({ guest, table, conflict }) => {
      const tr = el("tr");
      tr.tabIndex = 0;
      const name = el("td", "gl-name", guest.name);
      if (conflict) {
        const warn = el("span", "warn-mark");
        warn.innerHTML = ICONS.alert;
        warn.title = "A seating preference isn't met";
        name.append(warn);
      }
      tr.append(name, el("td", table ? "" : "gl-unseated", table ? table.name : "Unseated"), el("td", "gl-note", guest.note || ""));
      const open = () => {
        closeDialog();
        if (table) focusTable(table.id);
        else views.show("list"); // phones: unseated guests are only in the list
        openCard(guest.id, table ? "floor" : "panel");
      };
      tr.addEventListener("click", open);
      tr.addEventListener("keydown", e => { if (e.key === "Enter") open(); });
      return tr;
    }));
    empty.hidden = rows.length > 0;
  }
  fill();

  const download = labelButton("btn push-left", ICONS.download, "Download as spreadsheet", () => downloadGuestList(everyone));
  openWideDialog(body, dialogFoot(download, textButton("btn primary", "Done", closeDialog)));
  if (mousePointer.matches) search.focus();
  else search.blur();
}

// A CSV file (opens in Excel, Numbers or Google Sheets): name, table, notes.
// Text starting with = + - or @ gets a ' in front, so a spreadsheet shows
// it as text instead of running it as a formula.
function downloadGuestList(everyone) {
  const cell = v => `"${String(v).replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`;
  const lines = [["Name", "Table", "Notes"].map(cell).join(",")];
  for (const { guest, table } of everyone) lines.push([guest.name, table ? table.name : "Unseated", guest.note || ""].map(cell).join(","));
  const name = store.plan.eventName.replace(/[^\w -]+/g, "").trim() || "guest-list";
  downloadFile(`${name} - guest list.csv`, "﻿" + lines.join("\r\n"), "text/csv");
}
