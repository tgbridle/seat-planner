"use strict";
// Seating preferences between two guests, and the conflicts when the plan
// breaks one. A preference is only judged once both guests have a seat.
//
//   sameTable       at the same table
//   differentTable  at different tables
//   nextTo          in neighbouring seats
//   notNextTo       not in neighbouring seats

const RULE_INFO = {
  sameTable: { label: "Same table as" },
  differentTable: { label: "Different table from" },
  nextTo: { label: "Next to" },
  notNextTo: { label: "Not next to" },
};

// Preferences that can't both be true for the same two people. Adding one
// replaces the other.
const OPPOSITE_RULES = {
  sameTable: ["differentTable"],
  differentTable: ["sameTable", "nextTo"],
  nextTo: ["notNextTo", "differentTable"],
  notNextTo: ["nextTo"],
};

function isBroken(plan, rule) {
  const a = locateGuest(plan, rule.a), b = locateGuest(plan, rule.b);
  if (!a || !b || !a.table || !b.table) return false;
  const sameTable = a.table === b.table;
  const neighbours = sameTable && neighbourSeats(a.table, a.index).includes(b.index);
  switch (rule.type) {
    case "sameTable": return !sameTable;
    case "differentTable": return sameTable;
    case "nextTo": return !neighbours;
    case "notNextTo": return neighbours;
    default: return false;
  }
}

// Every broken preference: [{ rule, a, b }], where a and b say where each guest is.
function findConflicts(plan) {
  return plan.rules
    .filter(rule => isBroken(plan, rule))
    .map(rule => ({ rule, a: locateGuest(plan, rule.a), b: locateGuest(plan, rule.b) }));
}

// Which guests and tables are caught up in a conflict, for highlighting.
function conflictMarks(conflicts) {
  const guests = new Set(), tables = new Map();
  for (const { a, b } of conflicts) {
    guests.add(a.guest.id);
    guests.add(b.guest.id);
    for (const t of new Set([a.table, b.table])) tables.set(t.id, (tables.get(t.id) || 0) + 1);
  }
  return { guests, tables };
}

function describeConflict({ rule, a, b }) {
  const A = a.guest.name, B = b.guest.name;
  switch (rule.type) {
    case "sameTable":
      return `${A} and ${B} should be at the same table, but ${A} is at ${a.table.name} and ${B} is at ${b.table.name}.`;
    case "differentTable":
      return `${A} and ${B} should be at different tables, but they're both at ${a.table.name}.`;
    case "nextTo":
      return a.table === b.table
        ? `${A} and ${B} should sit next to each other, but they're apart at ${a.table.name}.`
        : `${A} and ${B} should sit next to each other, but they're at different tables.`;
    case "notNextTo":
      return `${A} and ${B} shouldn't sit next to each other at ${a.table.name}.`;
    default:
      return "";
  }
}

// Ways to fix a conflict: [{ label, run }], best first, ending with
// removing the preference.
function conflictFixes({ rule, a, b }) {
  const A = a.guest, B = b.guest;
  const fixes = [];
  if (rule.type === "sameTable") {
    fixes.push({ label: `Move ${A.name} to ${b.table.name}`, run: () => moveGuest(A.id, { tableId: b.table.id }) });
    fixes.push({ label: `Move ${B.name} to ${a.table.name}`, run: () => moveGuest(B.id, { tableId: a.table.id }) });
  } else if (rule.type === "nextTo") {
    fixes.push({ label: `Seat ${A.name} next to ${B.name}`, run: () => seatNextTo(A.id, B.id) });
    fixes.push({ label: `Seat ${B.name} next to ${A.name}`, run: () => seatNextTo(B.id, A.id) });
  } else if (rule.type === "differentTable") {
    for (const g of [A, B]) {
      const to = bestOtherTable(store.plan, g.id, a.table.id);
      fixes.push(to
        ? { label: `Move ${g.name} to ${to.name}`, run: () => moveGuest(g.id, { tableId: to.id }) }
        : { label: `Unseat ${g.name}`, run: () => moveGuest(g.id, { tableId: null }) });
    }
  } else if (rule.type === "notNextTo") {
    fixes.push({ label: `Move ${A.name} away from ${B.name}`, run: () => moveAwayFrom(A.id, B.id) });
    fixes.push({ label: `Move ${B.name} away from ${A.name}`, run: () => moveAwayFrom(B.id, A.id) });
  }
  fixes.push({ label: "Remove this preference", run: () => removeRule(rule.id) });
  return fixes;
}

// Adds a preference. It replaces any that contradict it for the same two
// people.
function putRule(plan, type, a, b) {
  const pair = r => (r.a === a && r.b === b) || (r.a === b && r.b === a);
  const kept = plan.rules.filter(r => !(pair(r) && OPPOSITE_RULES[type].includes(r.type)));
  plan.rules = cleanRules(plan, [...kept, { id: uid(), type, a, b }]);
}

// Moves guest a into a seat beside guest b: an empty one if there is one,
// otherwise swapping with whoever sits beside b (they take a's old place).
// Returns false if b has no seat.
function placeNextTo(plan, aId, bId) {
  const a = locateGuest(plan, aId), b = locateGuest(plan, bId);
  if (!a || !b || !b.table) return false;
  const table = b.table;
  const spots = neighbourSeats(table, b.index);
  if (a.table === table && spots.includes(a.index)) return true;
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
  return true;
}

// Seats everyone on the unseated list who fits, in the free seats that
// best suit their seating preferences. Returns { seated, left }: how many
// were seated and how many still need a seat.
function seatUnseated(plan) {
  let seated = 0, left = 0;
  for (const guest of [...plan.unseated]) {
    const table = tableWithRoomFor(plan, guest.id);
    if (!table) { left++; continue; }
    plan.unseated.splice(plan.unseated.indexOf(guest), 1);
    table.seats[bestSeatAt(plan, table, guest.id)] = guest;
    seated++;
  }
  return { seated, left };
}

// For auto-seating: the best table with a free seat for this guest (one
// where people they should sit with already are, never one with someone
// they should be kept apart from), or null if there's nowhere.
function tableWithRoomFor(plan, guestId) {
  const tableOf = id => { const found = locateGuest(plan, id); return found && found.table; };
  const partners = types => new Set(rulesFor(plan, guestId)
    .filter(r => types.includes(r.type)).map(r => tableOf(otherGuestId(r, guestId))).filter(Boolean));
  const avoid = partners(["differentTable"]);
  const want = partners(["sameTable", "nextTo"]);
  const options = plan.tables.filter(t => freeSeats(t) > 0 && !avoid.has(t));
  return options.find(t => want.has(t)) || options[0] || null;
}

// For auto-seating: the best empty seat at a table for this guest: beside
// anyone they should sit next to, and not beside anyone they shouldn't.
function bestSeatAt(plan, table, guestId) {
  const mine = rulesFor(plan, guestId);
  const near = type => new Set(mine.filter(r => r.type === type).map(r => otherGuestId(r, guestId)));
  const friends = near("nextTo"), avoid = near("notNextTo");
  let best = -1, bestScore = -Infinity;
  table.seats.forEach((g, i) => {
    if (g) return;
    let score = 0;
    for (const j of neighbourSeats(table, i)) {
      const n = table.seats[j];
      if (n && friends.has(n.id)) score += 10;
      if (n && avoid.has(n.id)) score -= 10;
    }
    if (score > bestScore) { best = i; bestScore = score; }
  });
  return best;
}

// A good table to move a guest to, other than `excludeId`: one where
// someone they should sit with already is, otherwise one with a free seat.
// Never a table with someone they should be kept apart from.
function bestOtherTable(plan, guestId, excludeId) {
  const tableOf = id => { const found = locateGuest(plan, id); return found && found.table; };
  const partners = types => new Set(rulesFor(plan, guestId)
    .filter(r => types.includes(r.type)).map(r => tableOf(otherGuestId(r, guestId))).filter(Boolean));
  const avoid = partners(["differentTable"]);
  const want = partners(["sameTable", "nextTo"]);
  const options = plan.tables.filter(t => t.id !== excludeId && !avoid.has(t));
  return options.find(t => want.has(t)) || options.find(t => freeSeats(t) > 0) || null;
}
