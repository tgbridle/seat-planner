"use strict";
// The open event, its undo history, and the user's list of events.
//
// Every change to a plan goes through store.commit(), which records an
// undo step, saves, and tells the screen to redraw. Parts of the page
// listen with store.subscribe(fn); fn gets one of:
//   "plan"  - the plan changed; redraw
//   "text"  - only a name changed; update text in place
//   "event" - a different event (or a shared plan) was opened
//   "saved" - the save status changed

const store = (() => {
  const HISTORY_LIMIT = 200;
  let account = null;
  let eventId = null;
  let plan = null;
  let readOnly = false;
  let saveFailed = false;
  let lastSaved = null;
  let undoStack = [];
  let redoStack = [];
  const listeners = new Set();

  const emit = kind => listeners.forEach(fn => fn(kind));

  function persist() {
    if (readOnly || !eventId) return;
    const entry = account.events.find(e => e.id === eventId);
    entry.name = plan.eventName;
    entry.updatedAt = Date.now();
    saveFailed = !(storage.savePlan(eventId, plan) && storage.saveAccount(account));
    if (!saveFailed) lastSaved = Date.now();
    emit("saved");
  }

  // Applies a change to the plan, with an undo step. Changes that don't
  // actually change anything are ignored. soft = only text changed, so the
  // page updates text in place instead of redrawing (redrawing mid-click
  // would swallow the click the user is making).
  function commit(change, { soft = false } = {}) {
    if (readOnly) return;
    const before = JSON.stringify(plan);
    change(plan);
    pruneRules(plan);
    if (placeUnplaced(plan)) soft = false;
    if (JSON.stringify(plan) === before) return;
    undoStack.push(before);
    if (undoStack.length > HISTORY_LIMIT) undoStack.shift();
    redoStack = [];
    persist();
    emit(soft ? "text" : "plan");
  }

  function stepHistory(from, to) {
    if (readOnly || !from.length) return;
    to.push(JSON.stringify(plan));
    plan = JSON.parse(from.pop());
    persist();
    emit("plan");
  }

  function load(id, newPlan) {
    eventId = id;
    plan = newPlan;
    readOnly = false;
    undoStack = [];
    redoStack = [];
    placeUnplaced(plan);
    account.currentEventId = id;
    storage.saveAccount(account);
    emit("event");
  }

  // Saves a plan as a brand new event and opens it.
  function addEvent(newPlan) {
    const id = uid();
    account.events.push({ id, name: newPlan.eventName, updatedAt: Date.now() });
    load(id, newPlan);
    persist();
  }

  function openEvent(id) {
    if (id === eventId && !readOnly) return true;
    const saved = storage.loadPlan(id);
    if (!saved) { toast("Sorry, that event couldn't be opened."); return false; }
    load(id, saved);
    return true;
  }

  // Most recently edited first.
  const sortedEvents = () => [...account.events].sort((a, b) => b.updatedAt - a.updatedAt);

  // The planner open in another tab saved something. Pick it up, so the two
  // tabs don't quietly overwrite each other's changes.
  window.addEventListener("storage", e => {
    if (!account || e.newValue == null) return;
    if (e.key === storage.ACCOUNT_KEY) {
      account.events = storage.loadAccount().events;
      emit("saved");
    } else if (!readOnly && e.key === storage.eventKey(eventId)) {
      const fresh = storage.loadPlan(eventId);
      if (!fresh) return;
      plan = fresh;
      undoStack = [];
      redoStack = [];
      emit("plan");
      toast("Updated with changes made in another tab");
    }
  });

  return {
    get plan() { return plan; },
    get eventId() { return eventId; },
    get user() { return account.user; },
    get readOnly() { return readOnly; },
    get saveFailed() { return saveFailed; },
    get lastSaved() { return lastSaved; },
    get canUndo() { return undoStack.length > 0; },
    get canRedo() { return redoStack.length > 0; },
    get events() { return sortedEvents(); },

    subscribe: fn => listeners.add(fn),
    commit,
    undo: () => stepHistory(undoStack, redoStack),
    redo: () => stepHistory(redoStack, undoStack),

    // Opens the last event used, or starts the first one.
    // Returns true on a first visit (nothing saved yet).
    init() {
      account = storage.loadAccount();
      const ids = account.events.map(e => e.id);
      for (const id of [account.currentEventId, ...ids]) {
        const saved = id && ids.includes(id) && storage.loadPlan(id);
        if (saved) { load(id, saved); return false; }
      }
      addEvent(createPlan("Our Wedding"));
      return true;
    },

    openEvent,

    createEvent: () => addEvent(createPlan("Untitled event")),

    // Adds the made-up sample wedding as one of the user's events, and opens it.
    createSampleEvent: () => addEvent(normalizePlan(createSamplePlan())),

    // Every event in full, for a backup file.
    exportAll: () => sortedEvents().map(e => (e.id === eventId ? plan : storage.loadPlan(e.id))).filter(Boolean),

    // Adds plans from a backup as new events (never overwrites). Returns how many.
    importAll(plans) {
      let added = 0;
      for (const raw of plans) {
        const restored = normalizePlan(raw);
        if (restored) { addEvent(restored); added++; }
      }
      return added;
    },

    duplicateEvent(id) {
      const saved = id === eventId ? structuredClone(plan) : storage.loadPlan(id);
      if (!saved) return;
      saved.eventName = cleanText("Copy of " + saved.eventName, 120);
      addEvent(saved);
    },

    // Returns true when it was the last event and a new, empty one started.
    deleteEvent(id) {
      storage.deletePlan(id);
      account.events = account.events.filter(e => e.id !== id);
      storage.saveAccount(account);
      if (id !== eventId) { emit("saved"); return false; }
      const next = sortedEvents()[0];
      if (next && openEvent(next.id)) return false;
      addEvent(createPlan("Untitled event"));
      return true; // a new, empty event took its place
    },

    // Shows a plan from a share link, without saving it anywhere.
    viewShared(sharedPlan) {
      eventId = null;
      plan = sharedPlan;
      readOnly = true;
      undoStack = [];
      redoStack = [];
      placeUnplaced(plan);
      emit("event");
    },

    // Keeps the shared plan being viewed as one of the user's own events.
    saveSharedCopy() {
      if (readOnly) addEvent(structuredClone(plan));
    },
  };
})();

// ================= Actions =================
// Everything the user can do to a plan. Each is one undo step.

// No tableId: the guest goes on the unseated guest list. No name: "Guest N".
// Returns the new guest's id so their card can be opened.
function addGuest(tableId, seatIndex, name) {
  let id;
  store.commit(p => {
    const guest = newGuest(name || "Guest " + p.nextGuest++);
    id = guest.id;
    if (tableId) seatGuest(findTable(p, tableId), guest, seatIndex);
    else p.unseated.push(guest);
  });
  return id;
}

// Deletes a guest from the plan entirely.
function removeGuest(guestId) {
  store.commit(p => {
    const found = locateGuest(p, guestId);
    if (found) takeOut(found);
  });
}

// Deletes several guests and tables at once (one undo step). Anyone else at
// those tables moves to the unseated list. A plan always has a table, so
// deleting them all leaves a new, empty one.
function deleteFromPlan(guestIds, tableIds = []) {
  store.commit(p => {
    for (const id of guestIds) {
      const found = locateGuest(p, id);
      if (found) takeOut(found);
    }
    const going = p.tables.filter(t => tableIds.includes(t.id));
    p.unseated.push(...going.flatMap(guestsOf));
    p.tables = p.tables.filter(t => !going.includes(t));
    if (!p.tables.length) {
      const fresh = createPlan("");
      p.tables = fresh.tables;
      p.nextTable = fresh.nextTable;
    }
  });
}

// The × beside a name: a seated guest goes back to the unseated guest
// list; for someone already unseated it asks, then deletes them.
function unseatOrRemove(guestId) {
  const found = locateGuest(store.plan, guestId);
  if (!found) return;
  if (found.table) {
    moveGuest(guestId, { tableId: null });
    return;
  }
  askToDelete([guestId]);
}

function renameGuest(guestId, name) {
  store.commit(p => {
    const found = locateGuest(p, guestId);
    if (found) found.guest.name = name;
  }, { soft: true });
}

// Moves a guest to:
//   { tableId, seatIndex }      a particular empty seat
//   { tableId }                 that table (first empty seat, or a new chair);
//                               their own table, from an end: back to the sides
//   { tableId: null }           "Guest list (unseated)"
//   { tableId, anchorId, after } just before/after another guest in the list
//   { tableId, end }            the "left" or "right" end of a rectangle
//   { tableId, at }             someone's place at the guest's own table
//   { tableId, gap: { row, k } } a gap in a row of their own rectangle
function moveGuest(guestId, { tableId = null, seatIndex = null, anchorId = null, after = false, end = null, at = null, gap = null }) {
  if (anchorId === guestId || at === guestId) return;
  store.commit(p => {
    const found = locateGuest(p, guestId);
    if (!found) return;
    const fromTableId = found.table ? found.table.id : null;
    if (tableId && fromTableId === tableId && seatIndex == null && anchorId == null) {
      // Moving round their own table
      const t = found.table;
      const dest = end ? { end } : at ? { seat: t.seats.findIndex(g => g && g.id === at) } : gap;
      if (dest) moveSeat(t, found.index, dest);
      else { const side = endAt(t, found.index); if (side) endToSides(t, side); }
      return;
    }
    takeOut(found);
    if (anchorId) insertGuest(p, found.guest, tableId, anchorId, after);
    else if (tableId && end) seatAtEnd(findTable(p, tableId), found.guest, end);
    else if (tableId) seatGuest(findTable(p, tableId), found.guest, seatIndex);
    else p.unseated.push(found.guest);
  });
}

// Moves an empty chair round its rectangle (`dest` as for moveSeat).
function moveEmptyChair(tableId, index, dest) {
  store.commit(p => {
    const t = findTable(p, tableId);
    if (t && !t.seats[index]) moveSeat(t, index, dest);
  });
}

// A table like the last one (or in the given shape), at `near` if given.
// Returns the new table's id.
function addTable(shape, near) {
  let id;
  store.commit(p => {
    const last = lastTable(p);
    const table = newTable(p, shape || (last ? last.shape : "rect"), last ? last.seats.length : DEFAULT_SEATS);
    id = table.id;
    if (near) Object.assign(table, findFreeSpot(p, table, near));
    p.tables.push(table);
  });
  return id;
}

// Several tables at once, as a neat grid in clear space to the right of
// the existing tables (or around `near` if the floor is empty). A single
// table goes in the nearest free spot to `near` instead.
// One undo step. Returns the new tables' ids.
function addTables(count, shape, seatCount, near) {
  const ids = [];
  store.commit(p => {
    const bounds = contentBounds(p);
    const cols = Math.ceil(Math.sqrt(count));
    const rows = Math.ceil(count / cols);
    for (let i = 0; i < count; i++) {
      const table = newTable(p, shape, seatCount);
      const g = geometry(table);
      const col = i % cols, row = Math.floor(i / cols);
      if (count === 1) {
        Object.assign(table, findFreeSpot(p, table, near));
      } else {
        const left = bounds ? bounds.right + 3 * MARGIN : near.x - (cols * (g.width + MARGIN)) / 2;
        const top = bounds ? bounds.top : near.y - (rows * (g.height + MARGIN)) / 2;
        table.x = snap(left + g.cx + col * (g.width + MARGIN));
        table.y = snap(top + g.cy + row * (g.height + MARGIN));
      }
      p.tables.push(table);
      ids.push(table.id);
    }
  });
  return ids;
}

// An empty copy of a table (same shape and seats), placed beside it.
// Returns the new table's id.
function duplicateTable(tableId) {
  let id;
  store.commit(p => {
    const index = p.tables.findIndex(t => t.id === tableId);
    const table = p.tables[index];
    const created = newTable(p, table.shape, table.seats.length);
    if (table.ends) created.ends = { ...table.ends };
    Object.assign(created, findFreeSpot(p, created, { x: table.x + geometry(table).width, y: table.y }));
    p.tables.splice(index + 1, 0, created);
    id = created.id;
  });
  return id;
}

// Sets how many chairs a table has, adding empty ones or taking empty ones
// away. It can't go below the number of people sat there, or above
// MAX_SEATS. Returns the number it ended up with. New chairs go along the
// sides; an empty end chair is the first to go.
function setSeats(tableId, count) {
  const table = findTable(store.plan, tableId);
  const target = clamp(Math.round(count), Math.max(1, guestsOf(table).length), MAX_SEATS);
  store.commit(p => {
    const t = findTable(p, tableId);
    while (t.seats.length < target) t.seats.splice(sideRange(t)[1], 0, null);
    while (t.seats.length > target) {
      if (dropEmptyEnd(t, "right") || dropEmptyEnd(t, "left")) continue;
      t.seats.splice(emptySideChair(t), 1);
    }
  });
  return target;
}

const changeSeats = (tableId, delta) => setSeats(tableId, findTable(store.plan, tableId).seats.length + delta);

// null clears it.
function setVenueCapacity(capacity) {
  store.commit(p => { p.venueCapacity = capacity; });
}

// Only rectangles have end chairs; in another shape they're just chairs.
function setShape(tableId, shape) {
  store.commit(p => {
    const table = findTable(p, tableId);
    table.shape = shape;
    if (shape !== "rect") delete table.ends;
  });
}

// Anyone sitting there moves to "Guest list (unseated)".
function removeTable(tableId) {
  store.commit(p => {
    p.unseated.push(...guestsOf(findTable(p, tableId)));
    p.tables = p.tables.filter(t => t.id !== tableId);
  });
}

// Changes where a table comes in the guest list (it doesn't move on the floor).
function reorderTable(tableId, anchorId, after) {
  if (tableId === anchorId) return;
  store.commit(p => {
    const [table] = p.tables.splice(p.tables.findIndex(t => t.id === tableId), 1);
    p.tables.splice(p.tables.findIndex(t => t.id === anchorId) + (after ? 1 : 0), 0, table);
  });
}

// Seats everyone on the unseated list who fits, in the free seats that
// best suit their seating preferences. Returns { seated, left }: how many
// were seated and how many still need a seat.
function autoSeatUnseated() {
  let seated = 0, left = 0;
  store.commit(p => {
    for (const guest of [...p.unseated]) {
      const table = tableWithRoomFor(p, guest.id);
      if (!table) { left++; continue; }
      p.unseated.splice(p.unseated.indexOf(guest), 1);
      table.seats[bestSeatAt(p, table, guest.id)] = guest;
      seated++;
    }
  });
  return { seated, left };
}

// Everyone at a table goes back to the unseated list; the table stays.
// Returns how many moved.
function clearTable(tableId) {
  const count = guestsOf(findTable(store.plan, tableId)).length;
  store.commit(p => {
    const table = findTable(p, tableId);
    p.unseated.push(...guestsOf(table));
    table.seats = table.seats.map(() => null);
  });
  return count;
}

// ----- Notes and seating preferences -----

// Soft: updates the page in place, so saving a note (when its box loses
// focus) doesn't redraw the guest card under a click the user is making.
function setNote(guestId, note) {
  store.commit(p => {
    const found = locateGuest(p, guestId);
    if (!found) return;
    const clean = cleanNote(note);
    if (clean) found.guest.note = clean;
    else delete found.guest.note;
  }, { soft: true });
}

// A new preference replaces any that contradict it for the same two people.
function addRule(type, a, b) {
  store.commit(p => {
    const pair = r => (r.a === a && r.b === b) || (r.a === b && r.b === a);
    const kept = p.rules.filter(r => !(pair(r) && OPPOSITE_RULES[type].includes(r.type)));
    p.rules = cleanRules(p, [...kept, { id: uid(), type, a, b }]);
  });
}

function removeRule(ruleId) {
  store.commit(p => { p.rules = p.rules.filter(r => r.id !== ruleId); });
}

// Moves guest a into a seat beside guest b: an empty one if there is one,
// otherwise swapping with whoever sits beside b (they take a's old place).
function seatNextTo(aId, bId) {
  store.commit(p => {
    const a = locateGuest(p, aId), b = locateGuest(p, bId);
    if (!a || !b || !b.table) return;
    const table = b.table;
    const spots = neighbourSeats(table, b.index);
    if (a.table === table && spots.includes(a.index)) return;
    const empty = spots.find(j => !table.seats[j]);
    if (empty != null) {
      takeOut(a);
      table.seats[empty] = a.guest;
    } else if (spots.length) {
      const j = spots[0];
      a.list[a.index] = table.seats[j];
      table.seats[j] = a.guest;
    } else { // a one-seat table: add a chair beside b
      takeOut(a);
      table.seats.splice(b.index + 1, 0, a.guest);
    }
  });
}

// Moves guest a to a seat at the same table that isn't beside guest b:
// an empty one, or swapping with someone; failing that, another table.
function moveAwayFrom(aId, bId) {
  store.commit(p => {
    const a = locateGuest(p, aId), b = locateGuest(p, bId);
    if (!a || !b || !a.table || a.table !== b.table) return;
    const table = a.table;
    const near = new Set([b.index, a.index, ...neighbourSeats(table, b.index)]);
    const far = table.seats.map((_, j) => j).filter(j => !near.has(j));
    const empty = far.find(j => !table.seats[j]);
    if (empty != null) {
      table.seats[a.index] = null;
      table.seats[empty] = a.guest;
    } else if (far.length) {
      const j = far[0];
      table.seats[a.index] = table.seats[j];
      table.seats[j] = a.guest;
    } else {
      const to = bestOtherTable(p, aId, table.id);
      takeOut(a);
      if (to) seatGuest(to, a.guest); else p.unseated.push(a.guest);
    }
  });
}

function renameTable(tableId, name) {
  store.commit(p => { findTable(p, tableId).name = name; }, { soft: true });
}

function renameEvent(name) {
  store.commit(p => { p.eventName = name; }, { soft: true });
}

function moveTable(tableId, x, y) {
  store.commit(p => { Object.assign(findTable(p, tableId), { x, y }); });
}
