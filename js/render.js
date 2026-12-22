"use strict";
// Drawing the plan: the tables on the floor, the guest list and the totals.
// The page is redrawn from the plan after every change.

// What's highlighted on screen. Not part of the plan, so not undoable.
const ui = {
  selectedTableId: null, // its menu stays showing
  hoverTableId: null,    // the table the mouse is over (or just left)
  cardGuestId: null,     // guest whose details card is open
  cardSource: "floor",   // where the card opened: "floor" or "panel"
  conflicts: [],         // broken seating preferences, worked out on each redraw
  marks: { guests: new Set(), tables: new Map() }, // who and which tables they involve
  selecting: false,      // the guest list is in Select mode (tick guests and tables to delete)
  picked: new Set(),     // the guests ticked in Select mode
  pickedTables: new Set(), // and the tables
};

// Phones and touch screens: the table menu docks at the bottom of the
// screen instead of hanging under the table, where it could run off the edge.
const compactQuery = matchMedia("(max-width: 860px), (hover: none)");
const phoneLayout = matchMedia("(max-width: 860px)"); // tabs, docked boxes
const isCompact = () => compactQuery.matches;
compactQuery.addEventListener("change", () => render());

const roomEl = document.getElementById("room");
const panelEl = document.getElementById("panel");
const listEl = document.getElementById("list");
const eventNameEl = document.getElementById("eventName");

function render() {
  const p = store.plan;
  if (ui.selectedTableId && !findTable(p, ui.selectedTableId)) ui.selectedTableId = null;
  document.body.classList.toggle("read-only", store.readOnly);
  eventNameEl.textContent = p.eventName;
  document.title = p.eventName + " · Seat Planner";
  ui.conflicts = findConflicts(p);
  ui.marks = conflictMarks(ui.conflicts);
  renderStats(p);
  roomEl.replaceChildren(...p.tables.map(renderTable));
  if (!canSelect(p)) ui.selecting = false;
  const stillThere = (picked, items) => new Set(items.map(x => x.id).filter(id => ui.selecting && picked.has(id)));
  ui.picked = stillThere(ui.picked, allGuests(p));
  ui.pickedTables = stillThere(ui.pickedTables, p.tables);
  document.body.classList.toggle("selecting", ui.selecting);
  listEl.replaceChildren(
    ...(store.readOnly ? [] : [renderListTools(p)]),
    renderUnseated(p),
    ...p.tables.map(renderGroup),
    ...(store.readOnly || ui.selecting ? [] : [renderAddTableRow()]),
    ...(ui.selecting ? [renderSelectBar()] : []),
  );
  selectTable(ui.selectedTableId);
  updateHistoryButtons();
  viewport.refresh(); // the plan's size may have changed
  if (ui.cardGuestId) drawCard();
}

// "20 total guests / 19 seated (1 unseated)", plus a progress bar.
function renderStats(p) {
  const total = allGuests(p).length, unseated = p.unseated.length, seated = total - unseated;
  document.getElementById("total").textContent = total;
  document.getElementById("totalLabel").textContent = total === 1 ? "total guest" : "total guests";
  document.getElementById("seated").textContent = seated;
  const note = document.getElementById("unseatedNote");
  note.textContent = `(${unseated} unseated)`;
  note.classList.toggle("some", unseated > 0);
  document.getElementById("meterFill").style.width = (total ? (seated / total) * 100 : 0) + "%";
  renderCapacity(p, total);

  const n = ui.conflicts.length;
  const conflictsBtn = document.getElementById("conflictsBtn");
  conflictsBtn.hidden = n === 0;
  document.getElementById("conflictsText").textContent = `${plural(n, "seating conflict")} · Review`;
  renderTabSummary(unseated, n);
}

// Venue capacity, with places left (or how many over) for the guest total.
function renderCapacity(p, total) {
  const cap = p.venueCapacity;
  const box = document.getElementById("capacity");
  box.hidden = store.readOnly && cap == null;
  const button = document.getElementById("capacityBtn");
  button.disabled = store.readOnly;
  button.classList.toggle("unset", cap == null);
  button.textContent = cap == null ? "Set capacity" : cap;
  const note = document.getElementById("capacityNote");
  note.textContent = cap == null ? "" : total > cap ? `${total - cap} over capacity` : `${plural(cap - total, "place")} left`;
  note.classList.toggle("over", cap != null && total > cap);
}

// Click the capacity to type a new one. Enter or click away saves;
// Escape cancels; clearing it removes the capacity.
function editCapacity() {
  const button = document.getElementById("capacityBtn");
  const input = el("input", "capacity-input");
  Object.assign(input, { type: "number", min: 1, max: MAX_CAPACITY, step: 1, inputMode: "numeric", value: store.plan.venueCapacity ?? "" });
  input.setAttribute("aria-label", "Venue capacity");
  let cancelled = false;
  input.addEventListener("keydown", e => {
    if (e.key === "Enter") input.blur();
    if (e.key === "Escape") { cancelled = true; input.blur(); }
  });
  input.addEventListener("blur", () => {
    input.replaceWith(button);
    const value = input.value.trim();
    const n = Math.round(Number(value));
    if (cancelled) return;
    if (value === "") setVenueCapacity(null);
    else if (n >= 1 && n <= MAX_CAPACITY) setVenueCapacity(n);
    else toast(`Venue capacity must be between 1 and ${MAX_CAPACITY.toLocaleString()}`);
  });
  button.replaceWith(input);
  input.focus();
  input.select();
}

function updateHistoryButtons() {
  document.getElementById("undo").disabled = !store.canUndo;
  document.getElementById("redo").disabled = !store.canRedo;
}

// Update names and notes everywhere, without redrawing.
function syncText() {
  const p = store.plan;
  eventNameEl.textContent = p.eventName;
  document.title = p.eventName + " · Seat Planner";
  for (const table of p.tables) {
    document.querySelectorAll(`[data-tname="${table.id}"]`).forEach(n => { n.textContent = table.name; });
  }
  for (const g of allGuests(p)) {
    document.querySelectorAll(`[data-gname="${g.id}"]`).forEach(n => {
      if (n.classList.contains("gtext")) fillPlanName(n, g.name);
      else n.textContent = g.name;
    });
    document.querySelectorAll(`[data-seat="${g.id}"]`).forEach(n => {
      n.textContent = initials(g.name);
      n.classList.toggle("has-note", !!g.note);
    });
    document.querySelectorAll(`.label[data-guest="${g.id}"]`).forEach(n => { n.title = g.name; });
    document.querySelectorAll(`.row[data-guest="${g.id}"]`).forEach(row => {
      const old = row.querySelector(".note-mark");
      const fresh = noteMark(g);
      if (old && fresh) old.replaceWith(fresh);
      else if (old) old.remove();
      else if (fresh) row.querySelector(".gname").after(fresh);
    });
  }
  updateHistoryButtons();
}

// The notes icon beside a name in the list, or null if they have no notes.
function noteMark(guest) {
  if (!guest.note) return null;
  const mark = el("span", "note-mark");
  mark.innerHTML = ICONS.note;
  return mark;
}

// "Guest 7" -> "G7", "Anna Smith" -> "AS"
const initials = name => name.trim().split(/\s+/).slice(0, 2).map(w => w[0]).join("").toUpperCase();

// A name on the plan, in two lines: everything up to the surname, then the
// surname (with any "van der", "de la" before it). Each line ends in "…" if
// it's too long, so the surname always shows.
function fillPlanName(node, name) {
  const words = name.trim().split(/\s+/);
  let cut = words.length - 1;
  while (cut > 1 && /^\p{Ll}/u.test(words[cut - 1])) cut--;
  const parts = cut > 0 ? [words.slice(0, cut).join(" "), words.slice(cut).join(" ")] : [name];
  // The space between keeps the text "First Last" for screen readers and
  // copying; between flex items it takes no room.
  node.replaceChildren(...parts.flatMap((part, i) => i ? [" ", el("span", "", part)] : [el("span", "", part)]));
  node.classList.toggle("two-line", parts.length > 1);
}

function countText(table) {
  const n = guestsOf(table).length, c = table.seats.length;
  return `${n} / ${c}` + (n === c ? " · Full" : "");
}

// ================= Selection and table menus =================
// One thing open at a time, like other planning and drawing apps:
// - Pressing a table itself (its top, name or menu) selects it and shows
//   its menu: under the table, or docked at the bottom on phones.
// - Pressing a guest, an empty seat or "Add guest" doesn't; opening a guest
//   card or the Add guest box closes the table's menu.
// - Pressing anywhere else, or Escape, deselects it. (Dragging the floor
//   to look around doesn't.)
// - With a mouse, pointing at a table top shows its menu too, and moving
//   the mouse away hides it (and deselects the table) after a moment,
//   unless you're typing in the menu.

const MENU_LINGER = 400; // ms after the mouse leaves
let hoverTimer = null;

function selectTable(tableId) {
  ui.selectedTableId = tableId;
  document.querySelectorAll("[data-table]").forEach(n => n.classList.toggle("selected", n.dataset.table === tableId));
  showMenus();
  renderTableBar();
}

// The docked table menu on phones and touch screens.
function renderTableBar() {
  const bar = document.getElementById("tableBar");
  const table = isCompact() && !store.readOnly && ui.selectedTableId && findTable(store.plan, ui.selectedTableId);
  bar.hidden = !table;
  document.body.classList.toggle("table-bar-open", !!table);
  bar.replaceChildren(...(table ? [renderBarHead(table), renderMenu(table, true)] : []));
}

// The table's name with a pencil: tap either to rename it here, just above
// the keyboard, where you can see what you type. (Renaming on the table
// itself put the name behind this menu once the keyboard opened.)
function renderBarHead(table) {
  const head = el("div", "bar-head");
  const title = el("span", "bar-title", table.name);
  title.dataset.tname = table.id; // kept up to date when the name changes
  title.title = "Rename table";
  title.addEventListener("click", () => editTableName(title, table.id));
  const pencil = iconButton("icon-btn small bar-edit", ICONS.pencil, "Rename table", () => editTableName(title, table.id));
  head.append(title, pencil);
  return head;
}

// Renames the selected table in the docked menu, if it's showing.
function renameInTableBar() {
  const title = document.querySelector("#tableBar:not([hidden]) .bar-title");
  if (title) editTableName(title, ui.selectedTableId);
  return !!title;
}

function showMenus() {
  roomEl.querySelectorAll(".table-wrap").forEach(w =>
    w.classList.toggle("menu-open", w.dataset.table === ui.selectedTableId || w.dataset.table === ui.hoverTableId));
}

function setHoverTable(tableId) {
  clearTimeout(hoverTimer);
  ui.hoverTableId = tableId;
  showMenus();
}

// Closes the table's menu, e.g. when a guest's card opens.
function closeTableMenus() {
  clearTimeout(hoverTimer);
  if (ui.selectedTableId) selectTable(null);
  if (ui.hoverTableId) setHoverTable(null);
}

// Parts of a table that are about its guests, not the table itself.
const GUEST_PARTS = ".seat, .label, .add-pill, .conflict-badge";

function hoverMenu(wrap, tableId) {
  // The table top or its menu: show the menu. A guest or seat: don't.
  wrap.addEventListener("pointerover", e => {
    if (e.pointerType !== "mouse" || document.querySelector(".drag-ghost")) return;
    clearTimeout(hoverTimer);
    const onGuest = e.target.closest(GUEST_PARTS);
    if (!onGuest) setHoverTable(tableId);
    else if (ui.hoverTableId === tableId && ui.selectedTableId !== tableId) setHoverTable(null);
  });
  wrap.addEventListener("pointerleave", e => {
    if (e.pointerType !== "mouse") return;
    clearTimeout(hoverTimer);
    hoverTimer = setTimeout(() => {
      if (ui.hoverTableId === tableId) setHoverTable(null);
      // Moving away deselects too, unless you're typing in its menu.
      const typing = document.activeElement.matches(".table-menu input") && wrap.contains(document.activeElement);
      if (ui.selectedTableId === tableId && !typing && !isDialogOpen()) selectTable(null);
    }, MENU_LINGER);
  });
}

// Pressing anywhere else deselects the table. Empty floor is left to the
// floor itself: a tap there deselects, but dragging to look around doesn't.
document.addEventListener("pointerdown", e => {
  const t = e.target;
  if (ui.hoverTableId && !t.closest(`.table-wrap[data-table="${ui.hoverTableId}"]`)) setHoverTable(null);
  const id = ui.selectedTableId;
  if (!id || isDialogOpen()) return;
  const onTable = t.closest(`.table-wrap[data-table="${id}"]`) && !t.closest(GUEST_PARTS);
  const onItsList = t.closest(`.group[data-table="${id}"]`) && !t.closest(".row, .add-guest-row");
  const onFloor = t.closest("#floor") && !t.closest(".table-wrap");
  if (!onTable && !onItsList && !onFloor && !t.closest("#tableBar, .toast, .popover")) selectTable(null);
});

// Selects a table and brings it into view, on the floor and in the list.
function focusTable(tableId) {
  if (!tableId) return;
  views.show("plan"); // on phones, switch to the table plan
  selectTable(tableId);
  const table = findTable(store.plan, tableId);
  if (table) viewport.reveal(box(table));
  // Side panel: scroll the list to it too. (On phones the list is on its
  // own tab, and should open at the top next time.)
  const group = listEl.querySelector(`.group[data-table="${tableId}"]`);
  if (group && !views.active) group.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

// ================= Tables on the floor =================

function renderTable(table) {
  const editable = !store.readOnly;
  const g = geometry(table);
  const { W, H, cx, cy } = g;
  const b = box(table, g);

  const wrap = el("div", "table-wrap");
  wrap.dataset.table = table.id;
  Object.assign(wrap.style, { left: b.left + "px", top: b.top + "px", width: g.width + "px", height: g.height + "px" });

  // Table top: shows the name and count; drag it to move the table.
  const surface = el("div", "surface shape-" + table.shape);
  Object.assign(surface.style, { left: cx - W / 2 + "px", top: cy - H / 2 + "px", width: W + "px", height: H + "px" });
  const tname = el("span", "tname", table.name);
  tname.dataset.tname = table.id;
  const count = el("span", "tcount", countText(table));
  count.classList.toggle("full", guestsOf(table).length === table.seats.length);
  surface.append(tname, count);
  const conflictCount = ui.marks.tables.get(table.id);
  if (conflictCount) {
    // Tap it to see what the conflict is (and fix it).
    const badge = iconButton("conflict-badge", ICONS.alert,
      plural(conflictCount, "seating conflict") + " at this table: click to see", () => openConflictsDialog(table.id));
    badge.append(String(conflictCount));
    surface.append(badge);
  }
  wrap.append(surface);

  if (editable) {
    // Pressing the table itself (its top, name or menu) selects it; pressing
    // one of its guests or seats doesn't (see "Selection and table menus").
    wrap.addEventListener("pointerdown", e => { if (!e.target.closest(GUEST_PARTS)) selectTable(table.id); });
    hoverMenu(wrap, table.id);
    // With a mouse, click the name to rename. With a finger, the first tap
    // just selects the table (so the keyboard doesn't pop up); tap again to
    // rename, in the docked menu where it isn't hidden by the keyboard.
    let renameOnClick = false;
    tname.title = "Click to rename table";
    tname.addEventListener("pointerdown", e => {
      renameOnClick = e.pointerType === "mouse" || ui.selectedTableId === table.id;
    });
    tname.addEventListener("click", e => {
      e.stopPropagation();
      if (renameOnClick && !(isCompact() && renameInTableBar())) editTableName(tname, table.id);
    });
    const add = labelButton("add-pill", ICONS.plus, "Add guest", e => {
      e.stopPropagation();
      openPicker(add, { tableId: table.id }, "floor");
    });
    add.title = "Add a guest to " + table.name;
    surface.append(add);
    dropTarget(surface, { tableId: table.id });
    tableDrag(surface, wrap, table, g);
  }

  table.seats.forEach((guest, i) => {
    const p = g.placed[i];
    const at = { left: cx + p.x + "px", top: cy + p.y + "px" };

    if (!guest) {
      const empty = el("button", "seat open");
      empty.dataset.index = i;
      empty.innerHTML = ICONS.plus;
      empty.title = "Add a guest here";
      empty.setAttribute("aria-label", "Add a guest here");
      Object.assign(empty.style, at);
      if (editable) {
        empty.addEventListener("click", e => { e.stopPropagation(); openPicker(empty, { tableId: table.id, seatIndex: i }, "floor"); });
        dropTarget(empty, { tableId: table.id, seatIndex: i });
        if (table.shape === "rect") chairDraggable(empty, table.id, i);
      }
      wrap.append(empty);
      return;
    }

    const seat = el("div", "seat", initials(guest.name));
    seat.dataset.seat = guest.id;
    seat.dataset.guest = guest.id;
    seat.title = guest.name;
    seat.classList.toggle("conflict", ui.marks.guests.has(guest.id));
    seat.classList.toggle("has-note", !!guest.note);
    Object.assign(seat.style, at);

    const label = el("div", "label");
    label.dataset.guest = guest.id;
    label.title = guest.name; // notes show in a bubble on hover (see noteTip)
    label.classList.toggle("conflict", ui.marks.guests.has(guest.id));
    // Names beside a seat line up against it rather than floating in the middle
    if (p.nx < -0.5) label.classList.add("on-left");
    else if (p.nx > 0.5) label.classList.add("on-right");
    Object.assign(label.style, {
      left: cx + p.lx + "px",
      top: cy + p.ly + "px",
      transform: `translate(${-50 + 50 * p.nx}%, ${-50 + 50 * p.ny}%)`,
    });
    const text = el("span", "gtext");
    fillPlanName(text, guest.name);
    text.dataset.gname = guest.id;
    label.append(text);

    if (editable) {
      label.append(iconButton("x", "×", "Unseat (back to the guest list)", () => unseatOrRemove(guest.id)));
      for (const node of [seat, label]) {
        node.addEventListener("click", e => { e.stopPropagation(); openCard(guest.id, "floor"); });
        draggable(node, guest.id);
        dropTarget(node, { tableId: table.id, at: guest.id });
      }
    }
    wrap.append(seat, label);
  });

  // While a guest (or one of this table's empty chairs) is being dragged, a
  // spot shows at each end of a rectangle that has no chair there yet: drop
  // them on it to sit at that end.
  if (editable && table.shape === "rect") {
    for (const side of ["left", "right"]) {
      if (table.ends && table.ends[side]) continue;
      const slot = el("div", "seat end-slot");
      slot.innerHTML = ICONS.plus;
      slot.dataset.end = side;
      slot.title = `Seat them at the ${side} end`;
      Object.assign(slot.style, { left: cx + (side === "left" ? -1 : 1) * (W / 2 + GAP) + "px", top: cy + "px" });
      dropTarget(slot, { tableId: table.id, end: side });
      wrap.append(slot);
    }
  }

  if (editable && !isCompact()) wrap.append(renderMenu(table));
  return wrap;
}

// The bin for a table: in its options on the plan, and in the guest list.
function removeTableButton(className, table) {
  const del = iconButton(className, ICONS.trash,
    guestsOf(table).length ? "Remove table (its guests move to the unseated guest list)" : "Remove table", () => confirmRemoveTable(table));
  if (store.plan.tables.length === 1) {
    del.disabled = true;
    del.title = "You need at least one table";
  }
  return del;
}

// An empty table goes straight away; one with guests asks first.
async function confirmRemoveTable(table) {
  const n = guestsOf(table).length;
  if (n) {
    const ok = await confirmDialog({
      title: "Remove this table?",
      message: `"${table.name}" has ${plural(n, "guest")}. ${n === 1 ? "They'll" : "They'll all"} move to the ${UNSEATED_LABEL}, ready to seat somewhere else.`,
      confirmText: "Remove table",
      danger: true,
    });
    if (!ok || !findTable(store.plan, table.id)) return;
  }
  removeTable(table.id);
}

// Options for a table: under it, or docked at the bottom on phones.
// Three groups (shape, seats, actions) that never split apart, so on a
// narrow screen the − always stays beside the number box.
function renderMenu(table, compact = false) {
  const menu = el("div", "table-menu" + (compact ? " compact" : ""));
  menu.dataset.menuFor = table.id;
  const guestCount = guestsOf(table).length;
  const group = (...children) => { const g = el("div", "menu-group"); g.append(...children); return g; };

  const shapes = SHAPES.map(shape => {
    const b = iconButton("menu-btn icon", ICONS[shape], SHAPE_NAMES[shape] + " table", () => setShape(table.id, shape));
    b.setAttribute("aria-pressed", String(table.shape === shape));
    return b;
  });

  // Seats stepper: can't go below the number of people sat down.
  const n = table.seats.length;
  const fewer = iconButton("menu-btn icon", ICONS.minus, "Remove an empty seat", () => changeSeats(table.id, -1));
  fewer.disabled = guestCount === n || n === 1;
  if (fewer.disabled) fewer.title = "No empty seats to remove";
  const more = iconButton("menu-btn icon", ICONS.plus, "Add a seat", () => changeSeats(table.id, 1));
  more.disabled = n >= MAX_SEATS;

  const copy = iconButton("menu-btn icon", ICONS.copy, "Duplicate table (same shape and seats)", () => focusTable(duplicateTable(table.id)));
  const del = removeTableButton("menu-btn icon danger", table);

  menu.append(
    group(...shapes), el("span", "menu-sep"),
    group(fewer, seatCountInput(table), more), el("span", "menu-sep"),
    group(copy, del),
  );
  return menu;
}

// The number of seats, as a box you can type into (Enter or click away to
// apply). The arrow keys also step it up and down.
function seatCountInput(table) {
  const label = el("label", "seat-count");
  const input = el("input");
  const n = table.seats.length;
  Object.assign(input, { type: "number", min: Math.max(1, guestsOf(table).length), max: MAX_SEATS, step: 1, inputMode: "numeric", value: n });
  input.setAttribute("aria-label", "Number of seats at " + table.name);
  const apply = () => {
    const wanted = Math.round(Number(input.value));
    if (!input.value.trim() || !Number.isFinite(wanted) || wanted === n) { input.value = n; return; }
    const stillTyping = document.activeElement === input; // arrow keys, not clicking away
    const got = setSeats(table.id, wanted);
    if (stillTyping) { // the menu was redrawn: carry on in the new box
      const fresh = document.querySelector(`[data-menu-for="${table.id}"] .seat-count input`);
      if (fresh) { fresh.focus(); fresh.select(); }
    }
    if (got !== wanted) {
      toast(got > wanted
        ? `${table.name} has ${plural(got, "guest")}, so it needs at least ${plural(got, "seat")}`
        : `A table can have up to ${MAX_SEATS} seats`);
    }
  };
  input.addEventListener("change", apply);
  input.addEventListener("keydown", e => {
    e.stopPropagation(); // typing here mustn't trigger shortcuts
    if (e.key === "Enter") input.blur();
    if (e.key === "Escape") { input.value = n; input.blur(); }
  });
  label.append(input, n === 1 ? " seat" : " seats");
  return label;
}

// ================= Guest list =================

function renderGroup(table) {
  const editable = !store.readOnly;
  const group = el("section", "group");
  group.dataset.table = table.id;

  const head = el("div", "group-head");
  const tname = el("span", "tname", table.name);
  tname.dataset.tname = table.id;
  const guests = guestsOf(table);
  const count = el("span", "tcount", `(${guests.length}/${table.seats.length})`);
  count.classList.toggle("full", guests.length === table.seats.length);
  head.append(tname, count);
  group.append(head, renderRows(guests, table.id, "No guests yet. Drag someone here."));

  if (editable && ui.selecting) {
    // Select mode: tap the table's heading to tick it (not its guests)
    head.prepend(pickBox(head, ui.pickedTables.has(table.id), () => togglePicked(ui.pickedTables, table.id)));
  } else if (editable) {
    const handle = el("span", "handle", "⋮⋮");
    handle.title = "Drag to reorder the list";
    head.prepend(handle);
    tableListDrag(handle, group, table.id);
    // On phones, selecting a table brings up its options in place of the
    // list, so a tap in the list mustn't do that.
    // Pressing a guest in it opens their card instead.
    group.addEventListener("pointerdown", e => {
      if (!views.active && !e.target.closest(".row, .add-guest-row")) selectTable(table.id);
    });
    dropTarget(group, { tableId: table.id });
    tname.title = "Click to rename table";
    tname.addEventListener("click", () => editTableName(tname, table.id));
    head.append(iconButton("icon-btn small edit-name", ICONS.pencil, "Rename table", () => editTableName(tname, table.id)));

    // Bottom right: send everyone at this table back to the unseated list,
    // or remove the table.
    const clear = textButton("clear-table", "Unseat all", () => {
      const moved = clearTable(table.id);
      toast(`Moved ${plural(moved, "guest")} to the guest list`, { label: "Undo", run: () => store.undo() });
    });
    clear.title = "Move everyone at this table to the unseated guest list";
    clear.hidden = guests.length === 0;
    const foot = el("div", "group-foot");
    foot.append(addGuestRow(table.id), clear, removeTableButton("icon-btn small remove-table", table));
    group.append(foot);
  }
  return group;
}

// Guests who haven't been given a table yet. Always at the top of the list.
function renderUnseated(p) {
  const guests = p.unseated;
  const group = el("section", "group unseated");
  group.classList.toggle("has-guests", guests.length > 0);

  const head = el("div", "group-head");
  const title = el("span", "unseated-title");
  title.innerHTML = ICONS.person;
  title.append(UNSEATED_LABEL);
  // "4 of 36": guests still to seat, of everyone, beside the heading
  const total = allGuests(p).length;
  const count = el("span", "badge", total ? `${guests.length} of ${total}` : "0");
  count.title = total ? `${plural(guests.length, "guest")} of ${total} still to seat` : "No guests yet";
  head.append(title, count);
  group.append(head);
  if (guests.length && !store.readOnly) {
    const auto = labelButton("auto-seat", ICONS.sparkle, `Auto-seat ${plural(guests.length, "guest")}`, autoSeat);
    auto.title = "Put these guests in free seats, following their seating preferences";
    group.append(auto);
  }
  group.append(renderRows(guests, null, "Everyone has a seat."));

  if (!store.readOnly) {
    dropTarget(group, { tableId: null });
    group.append(addGuestRow(null));
  }
  return group;
}

function renderRows(guests, tableId, emptyText) {
  const editable = !store.readOnly;
  const rows = el("ul", "rows");
  for (const g of guests) {
    const row = el("li", "row");
    row.dataset.guest = g.id;
    row.classList.toggle("conflict", ui.marks.guests.has(g.id));
    const name = el("span", "gname", g.name);
    name.dataset.gname = g.id;
    const marks = [noteMark(g)].filter(Boolean);
    if (ui.marks.guests.has(g.id)) {
      const warn = el("span", "warn-mark");
      warn.innerHTML = ICONS.alert;
      warn.title = "A seating preference isn't met";
      marks.push(warn);
    }

    if (editable && ui.selecting) {
      // Select mode: tap a name to tick it
      row.append(pickBox(row, ui.picked.has(g.id), () => togglePicked(ui.picked, g.id)), name, ...marks);
    } else if (editable) {
      const handle = el("span", "handle", "⋮⋮");
      handle.title = "Drag to move";
      handle.setAttribute("aria-hidden", "true");
      const x = iconButton("x", "×", tableId ? "Unseat (back to the guest list)" : "Remove guest", () => unseatOrRemove(g.id));
      row.append(handle, name, ...marks, x);
      row.tabIndex = 0;
      row.addEventListener("click", () => openCard(g.id, "panel"));
      row.addEventListener("keydown", e => { if (e.key === "Enter" && e.target === row) openCard(g.id, "panel"); });
      draggable(row, g.id);
      listDropTarget(row, tableId, g.id);
    } else {
      row.append(name, ...marks);
    }
    rows.append(row);
  }
  if (!guests.length) rows.append(el("li", "empty", emptyText));
  return rows;
}

// ----- Deleting guests and tables -----
// "Select" at the top of the guest list ticks guests and tables to delete,
// one, some or everything, with a warning before anything goes.

// A tick box, and what makes `node` work as one.
function pickBox(node, picked, toggle) {
  const box = el("span", "pick");
  box.innerHTML = picked ? ICONS.check : "";
  node.classList.add("pickable");
  node.classList.toggle("picked", picked);
  node.setAttribute("role", "checkbox");
  node.setAttribute("aria-checked", String(picked));
  node.tabIndex = 0;
  node.addEventListener("click", toggle);
  node.addEventListener("keydown", e => { if ((e.key === " " || e.key === "Enter") && e.target === node) { e.preventDefault(); toggle(); } });
  return box;
}

function togglePicked(set, id) {
  set.has(id) ? set.delete(id) : set.add(id);
  render();
}

function renderListTools(p) {
  const tools = el("div", "list-tools");
  if (!canSelect(p)) return tools;
  if (!ui.selecting) {
    const select = textButton("btn small", "Select", () => { ui.selecting = true; ui.picked.clear(); ui.pickedTables.clear(); closeCard(); render(); });
    select.title = "Tick guests and tables to delete them";
    tools.append(select);
    return tools;
  }
  const guestIds = allGuests(p).map(g => g.id), tableIds = p.tables.map(t => t.id);
  const allGuestsPicked = ui.picked.size === guestIds.length, allTablesPicked = ui.pickedTables.size === tableIds.length;
  const pickGuests = on => { ui.picked = new Set(on ? guestIds : []); };
  const pickTables = on => { ui.pickedTables = new Set(on ? tableIds : []); };

  // "All guests" and "All tables", so one kind can go and the other stay
  const kind = (label, picked, pick) => {
    const b = el("button", "pick-all");
    b.type = "button";
    b.append(pickBox(b, picked, () => { pick(!picked); render(); }), label);
    return b;
  };
  const all = allGuestsPicked && allTablesPicked;
  if (guestIds.length) tools.append(kind("All guests", allGuestsPicked, pickGuests));
  tools.append(
    kind("All tables", allTablesPicked, pickTables),
    textButton("btn small pick-everything", all ? "Select none" : "Select all", () => { pickGuests(!all); pickTables(!all); render(); }),
  );
  return tools;
}

// Nothing to pick in a plan that's just one empty table.
const canSelect = p => !store.readOnly && (allGuests(p).length > 0 || p.tables.length > 1);

// "2 guests", "1 table" or "2 guests and 1 table"
function countPicked(guests, tables) {
  return [guests && plural(guests, "guest"), tables && plural(tables, "table")].filter(Boolean).join(" and ");
}

function renderSelectBar() {
  const guests = ui.picked.size, tables = ui.pickedTables.size, n = guests + tables;
  const both = guests && tables;
  const bar = el("div", "select-bar");
  // With both kinds the count says which, and the button stays short to fit a phone
  const del = textButton("btn danger", n && !both ? `Delete ${countPicked(guests, tables)}` : "Delete",
    () => askToDelete([...ui.picked], [...ui.pickedTables]));
  del.disabled = !n;
  bar.append(el("span", "select-count", both ? countPicked(guests, tables) : `${n} selected`), textButton("btn", "Cancel", stopSelecting), del);
  return bar;
}

function stopSelecting() {
  ui.selecting = false;
  ui.picked.clear();
  ui.pickedTables.clear();
  render();
}

// The warning's title, message and button for these guests and tables.
function deleteWarning(p, guests, tables) {
  const total = allGuests(p).length;
  const everyone = guests.length === total && total > 1;
  const everyTable = tables.length === p.tables.length;
  const undo = " You can undo straight after" + (everyone || everyTable ? ", or download a backup first (person icon, top right)." : ".");
  const guestDetails = "with their seating preferences and notes.";
  const shortList = (items, word) => items.length <= 3 ? listNames(items.map(x => x.name))
    : `${items.slice(0, 3).map(x => x.name).join(", ")} and ${plural(items.length - 3, word)}`;

  if (!tables.length) {
    const seated = guests.filter(g => locateGuest(p, g.id).table).length;
    if (everyone) {
      return {
        title: "Delete the whole guest list?",
        message: `All ${total} guests will be deleted from this plan, ${guestDetails} Your tables stay, empty.${undo}`,
        confirmText: "Delete everyone",
      };
    }
    return {
      title: guests.length === 1 ? `Delete ${guests[0].name}?` : `Delete ${plural(guests.length, "guest")}?`,
      message: `${shortList(guests, "other")} will be deleted from this plan, ${guestDetails}`
        + (seated ? ` ${seated === guests.length ? (guests.length === 1 ? "Their seat stays" : "Their seats stay") : "Any seats they had stay"}, empty.` : "") + undo,
      confirmText: guests.length === 1 ? "Delete guest" : `Delete ${plural(guests.length, "guest")}`,
    };
  }

  // Guests at these tables who aren't being deleted themselves
  const going = new Set(guests.map(g => g.id));
  const staying = tables.flatMap(guestsOf).filter(g => !going.has(g.id)).length;
  const after = (staying ? ` ${plural(staying, "guest")} sat there ${staying === 1 ? "moves" : "move"} to the ${UNSEATED_LABEL}.` : "")
    + (everyTable ? " You'll have one new, empty table to start from." : "") + undo;
  const what = countPicked(guests.length, tables.length);
  if (guests.length) {
    const everything = everyTable && guests.length === total;
    return {
      title: everything ? "Delete all guests and tables?" : `Delete ${what}?`,
      message: `${what} will be deleted from this plan. Guests are deleted ${guestDetails}${after}`,
      confirmText: everything ? "Delete everything" : "Delete",
    };
  }
  return {
    title: everyTable && tables.length > 1 ? "Delete all your tables?" : tables.length === 1 ? `Delete ${tables[0].name}?` : `Delete ${what}?`,
    message: `${shortList(tables, "other")} will be deleted from this plan.${after}`,
    confirmText: tables.length === 1 ? "Delete table" : `Delete ${what}`,
  };
}

// Asks first, then deletes the guests (with their seating preferences) and
// tables. Undo brings them all back.
async function askToDelete(guestIds, tableIds = []) {
  const p = store.plan;
  const guests = allGuests(p).filter(g => guestIds.includes(g.id));
  const tables = p.tables.filter(t => tableIds.includes(t.id));
  if (!guests.length && !tables.length) return;
  if (!await confirmDialog({ ...deleteWarning(p, guests, tables), danger: true })) return;
  const gone = guests.map(g => g.id);
  const everyTable = tables.length === p.tables.length;
  if (ui.cardGuestId && gone.includes(ui.cardGuestId)) closeCard(false);
  ui.selecting = false;
  ui.picked.clear();
  ui.pickedTables.clear();
  deleteFromPlan(gone, tables.map(t => t.id));
  if (everyTable) viewport.fit(); // bring the new, empty table into view
  const what = guests.length + tables.length === 1 ? (guests[0] || tables[0]).name : countPicked(guests.length, tables.length);
  toast(`Deleted ${what}`, { label: "Undo", run: () => store.undo() });
}

// "Anna", "Anna and Ben", "Anna, Ben and Cat"
function listNames(names) {
  return names.length < 2 ? names.join("") : names.slice(0, -1).join(", ") + " and " + names[names.length - 1];
}

function addGuestRow(tableId) {
  const add = labelButton("add-guest-row", ICONS.plus, "Add guest", () => openPicker(add, { tableId }, "panel"));
  return add;
}

// Adds a table where you were last looking on the plan. On phones, from the
// Guest list tab, you stay on the list (see revealInList).
function renderAddTableRow() {
  return labelButton("add-table-row", ICONS.plus, "Add table", () => {
    const id = addTable(null, viewport.visibleCentre());
    if (views.list) revealInList(id);
    else focusTable(id);
  });
}

// Phones, on the Guest list tab: scroll to the new table in the list and
// flash it, with a shortcut to see it on the plan.
function revealInList(tableId) {
  const table = findTable(store.plan, tableId);
  const group = listEl.querySelector(`.group[data-table="${tableId}"]`);
  if (!table || !group) return;
  group.scrollIntoView({ behavior: "smooth", block: "center" });
  group.classList.add("just-added");
  setTimeout(() => group.classList.remove("just-added"), 1600);
  toast(`${table.name} added`, { label: "View on plan", run: () => focusTable(tableId) });
}
