"use strict";
// The seating plan and the basic operations on it. Nothing here touches
// the page; these functions only read and change plan objects.
//
// A plan looks like:
//   {
//     eventName: "Our Wedding",
//     tables: [{ id, name, shape, x, y, seats: [guest | null, ...], ends? }],
//     unseated: [guest, ...],   // guests without a table ("Guest list (unseated)")
//     venueCapacity: 120,       // how many people the venue holds, or null if not set
//     rules: [{ id, type, a, b }], // seating preferences between two guests (see RULE_TYPES)
//     nextGuest: 7,             // number for the next "Guest N"
//     nextTable: 2,             // number for the next "Table N"
//   }
//   guest = { id, name, note? }  // note: free text, e.g. "vegetarian"
//
// A table's seats list is its chairs, so its length is the table's capacity
// and null means an empty chair. x/y is the centre of the table top.
//
// A rectangle can also have a chair at either end: ends = { left, right }
// (left out when it has none). The seats list then runs: the left end
// chair, the top row, the bottom row, the right end chair.

const SHAPES = ["rect", "square", "round", "oval"];
const SHAPE_NAMES = { rect: "Rectangle", square: "Square", round: "Round", oval: "Oval" };
const DEFAULT_SEATS = 6;
const MAX_SEATS = 100;
const MAX_GUESTS = 2000;
const MAX_CAPACITY = 100000;
const MAX_NOTE = 500;
const MAX_RULES = 2000;
const UNSEATED_LABEL = "Guest list (unseated)";

// Seating preferences between two guests (a and b, either way round).
const RULE_TYPES = ["sameTable", "differentTable", "nextTo", "notNextTo"];

const newGuest = name => ({ id: uid(), name });

// A new plan: one empty table.
function createPlan(eventName) {
  return {
    eventName,
    tables: [{ id: uid(), name: "Table 1", shape: "rect", x: null, y: null, seats: Array(8).fill(null) }],
    unseated: [],
    venueCapacity: null,
    rules: [],
    nextGuest: 1,
    nextTable: 2,
  };
}

// Turns anything that claims to be a plan (an old save, a share link) into
// a valid plan, or returns null. Fixes up missing or broken parts, so the
// rest of the app can trust what it gets.
function normalizePlan(raw) {
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.tables)) return null;
  const ids = new Set();
  const id = value => {
    const ok = typeof value === "string" && /^[\w-]{1,40}$/.test(value) && !ids.has(value);
    const result = ok ? value : uid();
    ids.add(result);
    return result;
  };
  const number = v => (typeof v === "number" && Number.isFinite(v) ? v : null);
  let guestCount = 0;
  const guest = g => {
    if (!g || typeof g !== "object" || guestCount >= MAX_GUESTS) return null;
    guestCount++;
    const result = { id: id(g.id), name: cleanText(g.name) || "Guest" };
    const note = cleanNote(g.note);
    if (note) result.note = note;
    return result;
  };

  const tables = raw.tables.filter(t => t && typeof t === "object").slice(0, 500).map((t, i) => {
    // Plans saved by the first version had "guests" instead of "seats".
    let seats = Array.isArray(t.seats) ? t.seats : Array.isArray(t.guests) ? t.guests : [];
    seats = seats.slice(0, MAX_SEATS).map(guest);
    if (!seats.length) seats = Array(DEFAULT_SEATS).fill(null);
    const table = {
      id: id(t.id),
      name: cleanText(t.name, 80) || "Table " + (i + 1),
      shape: SHAPES.includes(t.shape) ? t.shape : "rect",
      x: number(t.x),
      y: number(t.y),
      seats,
    };
    if (table.shape === "rect" && t.ends && typeof t.ends === "object") {
      const left = t.ends.left === true, right = t.ends.right === true;
      if ((left || right) && seats.length >= left + right) table.ends = { left, right };
    }
    return table;
  });
  if (!tables.length) return null;

  const unseated = (Array.isArray(raw.unseated) ? raw.unseated : []).map(guest).filter(Boolean);
  const plan = {
    eventName: cleanText(raw.eventName, 120) || "My Upcoming Event",
    tables,
    unseated,
    venueCapacity: Number.isInteger(raw.venueCapacity) && raw.venueCapacity > 0 && raw.venueCapacity <= MAX_CAPACITY
      ? raw.venueCapacity : null,
  };
  plan.rules = cleanRules(plan, Array.isArray(raw.rules) ? raw.rules : []);
  const count = allGuests(plan).length;
  plan.nextGuest = Number.isInteger(raw.nextGuest) && raw.nextGuest > count ? raw.nextGuest : count + 1;
  plan.nextTable = Number.isInteger(raw.nextTable) && raw.nextTable > tables.length ? raw.nextTable : tables.length + 1;
  return plan;
}

// Notes keep their line breaks, unlike names.
const cleanNote = value => (typeof value === "string" ? value.trim().slice(0, MAX_NOTE) : "");

// Only valid rules between two different guests who are in the plan,
// with no repeats (the same two people and type, in either order).
function cleanRules(plan, rules) {
  const guestIds = new Set(allGuests(plan).map(g => g.id));
  const seen = new Set();
  const result = [];
  for (const r of rules) {
    if (!r || !RULE_TYPES.includes(r.type) || r.a === r.b || !guestIds.has(r.a) || !guestIds.has(r.b)) continue;
    const key = r.type + ":" + [r.a, r.b].sort().join(":");
    if (seen.has(key) || result.length >= MAX_RULES) continue;
    seen.add(key);
    result.push({ id: typeof r.id === "string" && /^[w-]{1,40}$/.test(r.id) ? r.id : uid(), type: r.type, a: r.a, b: r.b });
  }
  return result;
}

// After guests are removed, drop any rules that mention them.
function pruneRules(plan) {
  const guestIds = new Set(allGuests(plan).map(g => g.id));
  plan.rules = plan.rules.filter(r => guestIds.has(r.a) && guestIds.has(r.b));
}

const rulesFor = (plan, guestId) => plan.rules.filter(r => r.a === guestId || r.b === guestId);
const otherGuestId = (rule, guestId) => (rule.a === guestId ? rule.b : rule.a);

const findTable = (plan, id) => plan.tables.find(t => t.id === id);
const guestsOf = table => table.seats.filter(Boolean);
const freeSeats = table => table.seats.filter(g => !g).length;
const allGuests = plan => plan.tables.flatMap(guestsOf).concat(plan.unseated);
const lastTable = plan => plan.tables[plan.tables.length - 1];

// Where a guest is. `list` is the table's seats, or the unseated list
// (then `table` is null).
function locateGuest(plan, guestId) {
  for (const table of plan.tables) {
    const index = table.seats.findIndex(g => g && g.id === guestId);
    if (index !== -1) return { table, list: table.seats, index, guest: table.seats[index] };
  }
  const index = plan.unseated.findIndex(g => g.id === guestId);
  return index === -1 ? null : { table: null, list: plan.unseated, index, guest: plan.unseated[index] };
}

// A seated guest leaves an empty chair behind; an unseated one just goes.
function takeOut(found) {
  if (found.table) found.list[found.index] = null;
  else found.list.splice(found.index, 1);
}

// ----- End chairs (rectangles only) -----

// Where the chairs along the sides are in the seats list: [start, end).
function sideRange(table) {
  const e = table.ends || {};
  return [e.left ? 1 : 0, table.seats.length - (e.right ? 1 : 0)];
}

// The last empty chair along the sides, or -1.
function emptySideChair(table) {
  const [start, end] = sideRange(table);
  for (let i = end - 1; i >= start; i--) if (!table.seats[i]) return i;
  return -1;
}

// Takes away an empty end chair, if there is one. Returns true if it did.
function dropEmptyEnd(table, side) {
  const e = table.ends;
  if (!e || !e[side]) return false;
  const i = side === "left" ? 0 : table.seats.length - 1;
  if (table.seats[i]) return false;
  table.seats.splice(i, 1);
  e[side] = false;
  if (!e.left && !e.right) delete table.ends;
  return true;
}

// Seats a guest at one end of a rectangle. If there's no chair there yet,
// an empty chair moves there from the sides (or from the other end), so the
// table keeps its number of chairs; a full table gets an extra one. If
// someone's already at that end, the guest just joins the table.
function seatAtEnd(table, guest, side) {
  if (table.shape !== "rect") { seatGuest(table, guest); return; }
  const e = table.ends || {};
  if (e[side]) { seatGuest(table, guest, side === "left" ? 0 : table.seats.length - 1); return; }
  const spare = emptySideChair(table);
  if (spare !== -1) table.seats.splice(spare, 1);
  else dropEmptyEnd(table, side === "left" ? "right" : "left");
  if (side === "left") table.seats.unshift(guest); else table.seats.push(guest);
  table.ends = { left: !!(table.ends && table.ends.left), right: !!(table.ends && table.ends.right), [side]: true };
}

// Which end chair seat i is ("left" or "right"), or null.
function endAt(table, i) {
  const e = table.ends || {};
  if (e.left && i === 0) return "left";
  if (e.right && i === table.seats.length - 1) return "right";
  return null;
}

// Takes the guest at an end back to the long sides, with their chair, so the
// table goes back to its usual layout at that end.
function endToSides(table, side) {
  const guest = side === "left" ? table.seats.shift() : table.seats.pop();
  table.ends[side] = false;
  if (!table.ends.left && !table.ends.right) delete table.ends;
  const [start, end] = sideRange(table);
  table.seats.splice(side === "left" ? start : end, 0, guest);
}

// Moves guest i of a table into guest j's place, with the people between
// shifting along one. Someone at an end comes back to the sides with their
// chair; dropping someone on the person at an end swaps the two.
function moveWithinTable(table, i, j) {
  if (i === j || i < 0 || j < 0) return;
  if (endAt(table, j)) { [table.seats[i], table.seats[j]] = [table.seats[j], table.seats[i]]; return; }
  const guest = table.seats[i], target = table.seats[j];
  const from = endAt(table, i);
  table.seats.splice(i, 1);
  if (from) {
    table.ends[from] = false;
    if (!table.ends.left && !table.ends.right) delete table.ends;
    table.seats.splice(table.seats.indexOf(target), 0, guest);
  } else {
    table.seats.splice(j, 0, guest);
  }
}

// Moves the empty chair at seat i to one end of a rectangle, or with no
// `end`, from an end back to the sides. The number of chairs stays the same.
function moveChair(table, i, end) {
  if (table.shape !== "rect" || table.seats[i]) return;
  const from = endAt(table, i);
  if (!end) { if (from) endToSides(table, from); return; }
  if (from === end || (table.ends && table.ends[end])) return;
  table.seats.splice(i, 1);
  const ends = { left: !!(table.ends && table.ends.left), right: !!(table.ends && table.ends.right) };
  if (from) ends[from] = false;
  ends[end] = true;
  if (end === "left") table.seats.unshift(null); else table.seats.push(null);
  table.ends = ends;
}

// Puts a guest in the given empty seat, else the first empty chair along
// the sides, else an empty end chair. A full table gets an extra chair.
function seatGuest(table, guest, seatIndex) {
  if (seatIndex != null && !table.seats[seatIndex]) { table.seats[seatIndex] = guest; return; }
  const [start, end] = sideRange(table);
  let free = table.seats.slice(start, end).indexOf(null);
  free = free === -1 ? table.seats.indexOf(null) : start + free;
  if (free === -1) table.seats.splice(end, 0, guest); else table.seats[free] = guest;
}

// Puts a guest into a table's seats (or the unseated list) just before or
// after another guest, so they show up in that spot in the guest list.
// A table keeps its number of chairs if it has an empty one to give up.
// End chairs stay put: the guest goes along the sides.
function insertGuest(plan, guest, tableId, anchorId, after) {
  const table = tableId ? findTable(plan, tableId) : null;
  const list = table ? table.seats : plan.unseated;
  const anchor = list.findIndex(g => g && g.id === anchorId);
  let at = anchor === -1 ? list.length : anchor + (after ? 1 : 0);
  if (table) {
    const [start, end] = sideRange(table);
    at = clamp(at, start, end);
  }
  list.splice(at, 0, guest);
  if (table) {
    const empty = emptySideChair(table);
    if (empty !== -1) list.splice(empty, 1);
    else dropEmptyEnd(table, "right") || dropEmptyEnd(table, "left");
  }
}

function newTable(plan, shape, seatCount) {
  return { id: uid(), name: "Table " + plan.nextTable++, shape, x: null, y: null, seats: Array(seatCount).fill(null) };
}
