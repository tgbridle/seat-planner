"use strict";
// The seating plan and the basic operations on it. Nothing here touches
// the page; these functions only read and change plan objects.
//
// A plan looks like:
//   {
//     eventName: "Our Wedding",
//     tables: [{ id, name, shape, x, y, seats: [guest | null, ...] }],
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
    tables: [{ id: uid(), name: "Table 1", shape: "round", x: null, y: null, seats: Array(8).fill(null) }],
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
    return {
      id: id(t.id),
      name: cleanText(t.name, 80) || "Table " + (i + 1),
      shape: SHAPES.includes(t.shape) ? t.shape : "rect",
      x: number(t.x),
      y: number(t.y),
      seats,
    };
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
const padSeats = (guests, count) => guests.concat(Array(Math.max(0, count - guests.length)).fill(null));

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

// Puts a guest in the given empty seat, else the first empty seat.
// A full table gets an extra chair.
function seatGuest(table, guest, seatIndex) {
  if (seatIndex != null && !table.seats[seatIndex]) { table.seats[seatIndex] = guest; return; }
  const free = table.seats.indexOf(null);
  if (free === -1) table.seats.push(guest); else table.seats[free] = guest;
}

// Puts a guest into a table's seats (or the unseated list) just before or
// after another guest, so they show up in that spot in the guest list.
// A table keeps its number of chairs if it has an empty one to give up.
function insertGuest(plan, guest, tableId, anchorId, after) {
  const list = tableId ? findTable(plan, tableId).seats : plan.unseated;
  const anchor = list.findIndex(g => g && g.id === anchorId);
  const at = anchor === -1 ? list.length : anchor + (after ? 1 : 0);
  list.splice(at, 0, guest);
  if (tableId) {
    const empty = list.lastIndexOf(null);
    if (empty !== -1) list.splice(empty, 1);
  }
}

function newTable(plan, shape, seatCount) {
  return { id: uid(), name: "Table " + plan.nextTable++, shape, x: null, y: null, seats: Array(seatCount).fill(null) };
}
