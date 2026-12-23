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

// ----- Moving a seat around its own table -----
// A seat (someone, or an empty chair) moves to `dest` on the same table:
//   { seat: j }      takes seat j's place (on someone at an end: the two swap)
//   { row, k }       a rectangle's "top" or "bottom" row, before the k-th
//                    seat from the left (k = the row's length: at its right)
//   { end }          a rectangle's "left" or "right" end
// On a rectangle the moved seat lands as near as it can to where it was
// dropped, and everyone else moves as little as possible. They keep their
// order round the table, but the two rows may need to even up again (the
// top row has the extra seat when the count is odd), so someone near a
// corner may go round it.
function moveSeat(table, i, dest) {
  const seats = table.seats, j = dest.seat;
  if (i < 0 || i >= seats.length || j === i || (j != null && (j < 0 || j >= seats.length))) return;
  if (table.shape !== "rect") { if (j != null) ringShift(seats, i, j); return; }
  if (j != null && endAt(table, j)) { [seats[i], seats[j]] = [seats[j], seats[i]]; return; }

  const ends = { left: !!(table.ends && table.ends.left), right: !!(table.ends && table.ends.right) };
  const old = seatLayout("rect", seats.length, ends).seats;
  const tagged = seats.map((v, k) => ({ v, k })); // so we know who's who, empty chairs included
  const item = tagged[i], from = endAt(table, i);
  const [start, end] = sideRange(table);
  const t = Math.ceil((end - start) / 2);
  const top = tagged.slice(start, start + t), bottom = tagged.slice(start + t, end);
  let left = ends.left ? tagged[0] : null, right = ends.right ? tagged[tagged.length - 1] : null;

  // The others along the sides, in order round the table: clockwise from
  // the top left.
  const ring = [...top, ...bottom.slice().reverse()].filter(x => x !== item);
  if (from === "left") left = null; else if (from === "right") right = null;

  let row = null, goal = null, rings, between = null;
  if (dest.end) {
    if (dest.end === "left" ? left : right) return; // someone's already there
    if (dest.end === "left") left = item; else right = item;
    rings = [ring];
  } else {
    if (j != null) {
      row = top.includes(tagged[j]) ? "top" : "bottom";
      goal = old[j];
    } else {
      row = dest.row;
      const line = row === "top" ? top : bottom, k = clamp(dest.k, 0, line.length);
      goal = gapPoint(old, line.map(x => x.k), k, row);
      // Dropped between two people in a row: it should end up between them.
      // (At the end of a row, the one there may be pushed round the corner.)
      if (k > 0 && k < line.length) between = [line[k - 1], line[k]].filter(x => x !== item);
    }
    rings = Array.from({ length: ring.length + 1 }, (_, at) => insertAt(ring, at, item));
  }

  // Try laying each out along the two rows, turned a place or two either
  // way, and keep the one with the least movement.
  let best = null, bestCost = Infinity;
  for (const r of rings) {
    for (const turn of [0, 1, -1, 2, -2]) {
      const rot = ((turn % (r.length || 1)) + r.length) % (r.length || 1);
      const turned = [...r.slice(rot), ...r.slice(0, rot)];
      const tt = Math.ceil(turned.length / 2);
      const order = [...(left ? [left] : []), ...turned.slice(0, tt), ...turned.slice(tt).reverse(), ...(right ? [right] : [])];
      const pos = seatLayout("rect", order.length, { left: !!left, right: !!right }).seats;
      const topStart = left ? 1 : 0;
      let cost = 0;
      if (between) {
        const n = order.indexOf(item), inRow = m => (m >= topStart && m < topStart + tt) === (n >= topStart && n < topStart + tt);
        for (const x of between) { const m = order.indexOf(x); if (Math.abs(m - n) > 1 || !inRow(m)) cost += 500; }
      }
      order.forEach((x, n) => {
        if (x === item) {
          if (row && (n >= topStart && n < topStart + tt ? "top" : "bottom") !== row) cost += 1000;
          if (goal) cost += 4 * Math.hypot(pos[n].x - goal.x, pos[n].y - goal.y);
        } else {
          cost += Math.hypot(pos[n].x - old[x.k].x, pos[n].y - old[x.k].y) * (x.v ? 1 : 0.5);
        }
      });
      if (cost < bestCost - 0.01) { best = order; bestCost = cost; }
    }
  }
  if (!best) return;
  table.seats = best.map(x => x.v);
  if (left || right) table.ends = { left: !!left, right: !!right }; else delete table.ends;
}

// A copy of `list` with `x` put in at position `at`.
function insertAt(list, at, x) {
  return [...list.slice(0, at), x, ...list.slice(at)];
}

// Where a gap in a row is: between two seats, or half a seat beyond the
// row's first or last one.
function gapPoint(layout, indexes, k, row) {
  const xs = indexes.map(i => layout[i].x);
  const y = layout[indexes[0]] ? layout[indexes[0]].y : (row === "top" ? -1 : 1) * 78;
  if (!xs.length) return { x: 0, y };
  const half = xs.length > 1 ? (xs[1] - xs[0]) / 2 : SPACING / 2;
  const x = k === 0 ? xs[0] - half : k === xs.length ? xs[k - 1] + half : (xs[k - 1] + xs[k]) / 2;
  return { x, y };
}

// Moves seat i round a table into seat j's place, the ones between each
// shifting one place along, whichever way round is shorter.
function ringShift(seats, i, j) {
  const n = seats.length, item = seats[i];
  const step = (j - i + n) % n <= (i - j + n) % n ? 1 : -1;
  for (let k = i; k !== j; k = (k + step + n) % n) seats[k] = seats[(k + step + n) % n];
  seats[j] = item;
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

// Sets how many chairs a table has, adding empty ones or taking empty ones
// away. It can't go below the number of people sat there, or above
// MAX_SEATS. Returns the number it ended up with. New chairs go along the
// sides; an empty end chair is the first to go.
function resizeTable(table, count) {
  const target = clamp(Math.round(count), Math.max(1, guestsOf(table).length), MAX_SEATS);
  while (table.seats.length < target) table.seats.splice(sideRange(table)[1], 0, null);
  while (table.seats.length > target) {
    if (dropEmptyEnd(table, "right") || dropEmptyEnd(table, "left")) continue;
    table.seats.splice(emptySideChair(table), 1);
  }
  return target;
}

// A plan always has a table: if the last one went, a new, empty one
// takes its place. Returns true if it had to add one.
function keepATable(plan) {
  if (plan.tables.length) return false;
  const fresh = createPlan("");
  plan.tables = fresh.tables;
  plan.nextTable = fresh.nextTable;
  return true;
}

function newTable(plan, shape, seatCount) {
  return { id: uid(), name: "Table " + plan.nextTable++, shape, x: null, y: null, seats: Array(seatCount).fill(null) };
}
