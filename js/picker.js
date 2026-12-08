"use strict";
// A floating guest search box, used for:
//   - "Add guest" (on a table, in the list, or an empty seat): add someone
//     new, or move anyone already in the plan who isn't here yet
//   - picking the other person for a seating preference
// Typing filters the list. Up/Down arrows move, Enter chooses, Escape closes.
// A new name typed into "Add guest" is kept when you tap away or close it,
// so there's no extra button to press (Escape still cancels).

const pickerEl = document.getElementById("picker");
let pickerAnchor = null;
let pickerKeep = null; // adds the typed name as a new guest, if there is one

// options:
//   title        heading
//   placeholder  text in the empty search box
//   newGuest     (typed) => void; if given, the first option adds a new guest
//   candidates   [{ guest, where, unseated }] people to choose from
//   heading      label above the candidates
//   onPick       (guest) => void
function openSearch(anchor, { title, placeholder, newGuest, candidates, heading, onPick }) {
  if (store.readOnly) return;
  if (!pickerEl.hidden) closePicker(true);
  closeTableMenus(); // one thing open at a time
  pickerAnchor = anchor;

  const head = el("div", "card-head");
  head.append(el("span", "card-title", title), iconButton("icon-btn small", "×", "Close", () => closePicker(true)));

  const input = el("input", "input");
  Object.assign(input, { type: "search", placeholder, maxLength: 120, autocomplete: "off" });
  input.setAttribute("aria-label", placeholder);
  const list = el("ul", "picker-list");
  list.setAttribute("role", "listbox");

  let options = [];
  let active = 0;

  const choose = option => {
    closePicker();
    option.run();
  };

  const setActive = i => {
    if (!options.length) return;
    active = clamp(i, 0, options.length - 1);
    options.forEach((o, j) => o.node.classList.toggle("active", j === active));
    options[active].node.scrollIntoView({ block: "nearest" });
  };

  const fill = () => {
    const typed = cleanText(input.value);
    const query = typed.toLowerCase();
    options = [];
    list.replaceChildren();

    const addOption = (node, run) => {
      const index = options.length;
      node.setAttribute("role", "option");
      node.addEventListener("pointerenter", () => setActive(index));
      node.addEventListener("click", () => choose(options[index]));
      options.push({ node, run });
      list.append(node);
    };

    if (newGuest) {
      const fresh = el("li", "picker-option new");
      fresh.innerHTML = ICONS.plus;
      fresh.append(el("span", "picker-name", typed ? `Add "${typed}" as a new guest` : "Add a new guest"));
      addOption(fresh, () => newGuest(typed));
    }

    const matches = candidates.filter(c => c.guest.name.toLowerCase().includes(query));
    if (matches.length) list.append(el("li", "picker-section", heading));
    else list.append(el("li", "picker-empty", query ? "No one in your plan matches." : "No one else in your plan yet."));
    for (const { guest, where, unseated } of matches.slice(0, 100)) {
      const item = el("li", "picker-option");
      item.append(highlighted(guest.name, query), el("span", "picker-where" + (unseated ? " unseated" : ""), where));
      addOption(item, () => onPick(guest));
    }
    // With a search, jump to the first match rather than "new guest".
    setActive(newGuest && query && matches.length ? 1 : 0);
  };

  input.addEventListener("input", () => { fill(); placePicker(); }); // its height changes
  input.addEventListener("keydown", e => {
    if (e.key === "ArrowDown") { e.preventDefault(); setActive(active + 1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive(active - 1); }
    else if (e.key === "Enter") { e.preventDefault(); if (options[active]) choose(options[active]); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closePicker(); }
  });

  // Keeps a new name typed in "Add guest". Not when it's exactly someone
  // already in the plan: then they were searching, not adding.
  pickerKeep = newGuest && (() => {
    const typed = cleanText(input.value);
    if (!typed || allGuests(store.plan).some(g => g.name.toLowerCase() === typed.toLowerCase())) return;
    newGuest(typed);
    toast(`Added ${typed}`, { label: "Undo", run: () => store.undo() });
  });

  pickerEl.replaceChildren(head, input, list);
  pickerEl.hidden = false;
  document.body.classList.add("picking");
  fill();
  placePicker();
  input.focus({ preventScroll: true });
}

// "Add guest": someone new, or move someone here.
// target: { tableId (null = the unseated guest list), seatIndex (optional) }
// source: "floor" or "panel", for where a new guest's card opens.
function openPicker(anchor, target, source) {
  closeCard();
  const table = target.tableId && findTable(store.plan, target.tableId);
  const where = table ? table.name : "the unseated guest list";
  openSearch(anchor, {
    title: target.seatIndex != null ? `Seat at ${where}` : `Add to ${where}`,
    placeholder: "New name, or search your guests",
    newGuest: typed => {
      const id = addGuest(target.tableId, target.seatIndex, typed);
      if (!typed) openCard(id, source); // no name yet: straight into naming them
    },
    candidates: guestsElsewhere(target.tableId),
    heading: "Move someone here",
    onPick: guest => moveGuest(guest.id, target),
  });
}

// keep: add a new name that was typed (tapping away, or the ×).
function closePicker(keep = false) {
  if (pickerEl.hidden) return;
  const save = keep && pickerKeep;
  pickerEl.hidden = true;
  document.body.classList.remove("picking");
  pickerEl.replaceChildren();
  pickerAnchor = null;
  pickerKeep = null;
  if (save) save();
}

const describeWhere = found => (found.table ? { where: found.table.name, unseated: false } : { where: "Unseated", unseated: true });

// Guests not at this table: unseated first, then table by table.
function guestsElsewhere(tableId) {
  const p = store.plan;
  const found = tableId ? p.unseated.map(guest => ({ guest, where: "Unseated", unseated: true })) : [];
  for (const table of p.tables) {
    if (table.id !== tableId) found.push(...guestsOf(table).map(guest => ({ guest, where: table.name, unseated: false })));
  }
  return found;
}

// Everyone except the given guests, for picking a preference partner.
function everyoneExcept(excludeIds) {
  return allGuests(store.plan)
    .filter(g => !excludeIds.has(g.id))
    .map(guest => ({ guest, ...describeWhere(locateGuest(store.plan, guest.id)) }));
}

// The name with the searched-for part in bold (built from text nodes, so
// names are never treated as HTML).
function highlighted(name, query) {
  const span = el("span", "picker-name");
  const at = query ? name.toLowerCase().indexOf(query) : -1;
  if (at === -1) { span.textContent = name; return span; }
  span.append(name.slice(0, at), el("mark", null, name.slice(at, at + query.length)), name.slice(at + query.length));
  return span;
}

// Follows its button when the floor pans or zooms; closes if the button's gone.
function positionPicker() {
  if (pickerEl.hidden) return;
  if (pickerAnchor && pickerAnchor.isConnected) placePicker();
  else closePicker();
}

// Phones: a panel across the screen, just above the keyboard, over a dimmed
// page (like a messaging app's reply box). Bigger screens: by its button.
function placePicker() {
  if (phoneLayout.matches) dockAboveKeyboard(pickerEl);
  else {
    pickerEl.style.width = pickerEl.style.height = "";
    placeNear(pickerEl, pickerAnchor);
  }
}

// Pressing anywhere else closes it, keeping a new name that was typed.
document.addEventListener("pointerdown", e => {
  if (!pickerEl.hidden && !pickerEl.contains(e.target) && !(pickerAnchor && pickerAnchor.contains(e.target))) closePicker(true);
});
