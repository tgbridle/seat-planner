"use strict";
// The "Ask" box's side of things that doesn't touch the page: what Claude
// is told about the plan, checking what it sends back, and carrying it out.
//
// Claude never changes the plan itself. It picks actions from a fixed menu
// (ASK_ACTIONS below; the server's schema lists the same ones) and the app
// does the work, first on a copy for the preview, then for real as one undo
// step. Guests and tables are called G1, G2... and T1, T2... in what Claude
// sees, so it never handles the plan's own ids.

const ASK_ACTIONS = [
  "add_tables", "remove_tables", "clear_tables", "set_seats", "set_shape", "rename_table",
  "split_evenly", "consolidate", "auto_seat",
  "add_guests", "move_guests", "swap_guests", "seat_next_to", "delete_guests", "rename_guest", "set_note",
  "add_preference", "remove_preference", "set_capacity", "rename_event",
];
const ASK_MAX_ACTIONS = 40;
const ASK_MAX_NEW_TABLES = 50;
const ASK_MAX_NEW_GUESTS = 300;

const RULE_PHRASES = {
  sameTable: "at the same table",
  differentTable: "at different tables",
  nextTo: "next to each other",
  notNextTo: "not next to each other",
};

// ----- What Claude is told -----

// The plan as short text, plus the labels it uses: { text, refs }, where
// refs.guests and refs.tables map "G1"/"T1" to ids.
function askContext(plan) {
  const refs = { guests: new Map(), tables: new Map() };
  const labelOf = new Map();
  let n = 0;
  for (const g of [...plan.tables.flatMap(guestsOf), ...plan.unseated]) {
    const label = "G" + ++n;
    refs.guests.set(label, g.id);
    labelOf.set(g.id, label);
  }
  const guestText = g => `${labelOf.get(g.id)} ${g.name}${g.note ? ` [note: ${cleanText(g.note, 80)}]` : ""}`;
  const lines = [`Event: ${plan.eventName}`, "Tables (in list order):"];
  plan.tables.forEach((t, i) => {
    const label = "T" + (i + 1);
    refs.tables.set(label, t.id);
    const guests = guestsOf(t);
    lines.push(`${label} "${t.name}" (${SHAPE_NAMES[t.shape].toLowerCase()}, ${t.seats.length} seats, ${guests.length} seated)`
      + (guests.length ? ": " + guests.map(guestText).join("; ") : ""));
  });
  lines.push(`Unseated (${plan.unseated.length}): ` + (plan.unseated.map(guestText).join("; ") || "none"));
  lines.push("Preferences: " + (plan.rules.map(r => `${labelOf.get(r.a)} ${r.type} ${labelOf.get(r.b)}`).join("; ") || "none"));
  lines.push("Venue capacity: " + (plan.venueCapacity || "not set"));
  return { text: lines.join("\n"), refs };
}

// ----- Checking what comes back -----

// Turns Claude's actions into ones the app can trust: known types, labels
// that exist (swapped for ids), sensible numbers and tidy text. Anything
// that doesn't pass is dropped. Returns { actions, dropped }.
function checkAskActions(raw, refs) {
  const actions = [];
  let dropped = 0;
  for (const action of (Array.isArray(raw) ? raw : []).slice(0, ASK_MAX_ACTIONS)) {
    const fixed = checkAskAction(action, refs);
    if (fixed) actions.push(fixed); else dropped++;
  }
  if (Array.isArray(raw) && raw.length > ASK_MAX_ACTIONS) dropped += raw.length - ASK_MAX_ACTIONS;
  return { actions, dropped };
}

function checkAskAction(a, refs) {
  if (!a || typeof a !== "object" || !ASK_ACTIONS.includes(a.type)) return null;
  const guest = label => refs.guests.get(label) || null;
  const table = label => refs.tables.get(label) || null;
  const list = (labels, find) => {
    if (!Array.isArray(labels)) return null;
    const ids = [...new Set(labels.map(find))];
    return ids.length && !ids.includes(null) ? ids : null;
  };
  const whole = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
  const shape = s => (SHAPES.includes(s) ? s : null);
  const text = (v, max) => cleanText(typeof v === "string" ? v : "", max);
  const t = a.type;
  switch (t) {
    case "add_tables": {
      if (!whole(a.count, 1, ASK_MAX_NEW_TABLES)) return null;
      return { type: t, count: a.count, shape: shape(a.shape), seats: whole(a.seats, 1, MAX_SEATS) ? a.seats : null };
    }
    case "remove_tables": case "clear_tables": {
      const tables = list(a.tables, table);
      return tables && { type: t, tables };
    }
    case "set_seats": {
      const tables = list(a.tables, table);
      return tables && whole(a.seats, 1, MAX_SEATS) && { type: t, tables, seats: a.seats };
    }
    case "set_shape": {
      const tables = list(a.tables, table);
      return tables && shape(a.shape) && { type: t, tables, shape: a.shape };
    }
    case "rename_table": {
      const id = table(a.table), name = text(a.name, 80);
      return id && name && { type: t, table: id, name };
    }
    case "split_evenly": {
      const tables = Array.isArray(a.tables) && a.tables.length ? list(a.tables, table) : [];
      return tables && { type: t, tables, include_unseated: a.include_unseated !== false };
    }
    case "consolidate": {
      const keep = Array.isArray(a.keep) && a.keep.length ? list(a.keep, table) : [];
      return whole(a.count, 1, 500) && keep && keep.length <= a.count && { type: t, count: a.count, keep };
    }
    case "auto_seat":
      return { type: t };
    case "add_guests": {
      const names = (Array.isArray(a.names) ? a.names : []).map(n => text(n, 120)).filter(Boolean).slice(0, ASK_MAX_NEW_GUESTS);
      const id = a.table == null ? null : table(a.table);
      if (!names.length || (a.table != null && !id)) return null;
      return { type: t, names, table: id };
    }
    case "move_guests": {
      const guests = list(a.guests, guest);
      const id = a.table == null ? null : table(a.table);
      if (!guests || (a.table != null && !id)) return null;
      return { type: t, guests, table: id };
    }
    case "delete_guests": {
      const guests = list(a.guests, guest);
      return guests && { type: t, guests };
    }
    case "swap_guests": case "seat_next_to": {
      const one = guest(t === "swap_guests" ? a.a : a.guest), two = guest(t === "swap_guests" ? a.b : a.next_to);
      return one && two && one !== two && { type: t, a: one, b: two };
    }
    case "rename_guest": {
      const id = guest(a.guest), name = text(a.name, 120);
      return id && name && { type: t, guest: id, name };
    }
    case "set_note": {
      const id = guest(a.guest);
      return id && { type: t, guest: id, note: cleanNote(typeof a.note === "string" ? a.note : "") };
    }
    case "add_preference": case "remove_preference": {
      const one = guest(a.a), two = guest(a.b);
      const rule = RULE_TYPES.includes(a.rule) ? a.rule : null;
      if (!one || !two || one === two || (t === "add_preference" && !rule)) return null;
      return { type: t, rule, a: one, b: two };
    }
    case "set_capacity":
      if (a.capacity == null) return { type: t, capacity: null };
      return whole(a.capacity, 1, MAX_CAPACITY) && { type: t, capacity: a.capacity };
    case "rename_event": {
      const name = text(a.name, 120);
      return name && { type: t, name };
    }
  }
  return null;
}

// ----- Names that could mean more than one guest -----
// Claude tends to take "Sam" to mean Sam Turner when there's also a Samuel,
// so the app checks for itself: a first name on its own that could be more
// than one guest holds back any action involving those guests, and the
// preview asks which one was meant.

// Common short forms that aren't just the start of the full name.
const ASK_NICKNAMES = {
  abby: ["abigail"], alex: ["alexander", "alexandra", "alexis"], andy: ["andrew"], becky: ["rebecca"],
  beth: ["elizabeth", "bethany"], betty: ["elizabeth"], bill: ["william"], billy: ["william"],
  bob: ["robert"], bobby: ["robert"], charlie: ["charles", "charlotte"], chuck: ["charles"],
  dick: ["richard"], ed: ["edward", "edwin", "edmund"], eddie: ["edward"], harry: ["henry", "harold"],
  jack: ["john", "jackson"], jim: ["james"], jimmy: ["james"], jamie: ["james"], jen: ["jennifer"],
  jenny: ["jennifer"], kate: ["katherine", "catherine", "kathryn", "katie"], katie: ["katherine", "catherine", "kathryn"],
  kathy: ["katherine", "catherine", "kathryn"], liz: ["elizabeth"], lizzie: ["elizabeth"], maggie: ["margaret"],
  meg: ["margaret", "megan"], mike: ["michael"], mick: ["michael"], nick: ["nicholas", "nicola"],
  peggy: ["margaret"], rick: ["richard"], rob: ["robert"], sandy: ["alexander", "alexandra", "sandra"],
  steve: ["stephen", "steven"], sue: ["susan", "suzanne"], ted: ["edward", "theodore"], tom: ["thomas"],
  tony: ["anthony"], will: ["william"],
};

function nameCouldBe(word, first) {
  return word === first || (word.length >= 3 && first.startsWith(word)) || (ASK_NICKNAMES[word] || []).includes(first);
}

// The words in a request that could each mean more than one guest, with
// those guests: [{ word, guests: [guest, ...] }]. A surname straight after
// the name ("Sam Turner") settles it.
function askAmbiguousNames(plan, request) {
  const words = String(request || "").match(/[\p{L}'’-]+/gu) || [];
  const people = allGuests(plan).map(g => {
    const parts = g.name.toLowerCase().split(/\s+/).filter(Boolean);
    return { guest: g, first: parts[0] || "", rest: parts.slice(1) };
  });
  const found = new Map();
  words.forEach((raw, i) => {
    const word = raw.toLowerCase();
    if (word.length < 2 || found.has(word)) return;
    const matches = people.filter(p => nameCouldBe(word, p.first));
    if (matches.length < 2) return;
    const next = (words[i + 1] || "").toLowerCase().replace(/['’]s$/, "");
    if (next.length >= 2 && matches.filter(p => p.rest.some(s => s.startsWith(next))).length === 1) return;
    found.set(word, { word: raw, guests: matches.map(p => p.guest) });
  });
  return [...found.values()];
}

// The guest ids an action (after checkAskActions) refers to.
function askActionGuests(a) {
  return [...(a.guests || []), a.guest, a.a, a.b].filter(Boolean);
}

// Holds back the actions that involve a guest an ambiguous name could mean.
// Returns { actions, held, notes }.
function holdAmbiguous(plan, request, actions) {
  const unclear = askAmbiguousNames(plan, request);
  const kept = [], notes = [];
  let held = 0;
  for (const action of actions) {
    const ids = askActionGuests(action);
    const hit = unclear.filter(u => u.guests.some(g => ids.includes(g.id)));
    if (!hit.length) { kept.push(action); continue; }
    held++;
    for (const u of hit) {
      const note = `“${u.word}” could be ${orList(u.guests.map(g => g.name))}. Ask again with their full name.`;
      if (!notes.includes(note)) notes.push(note);
    }
  }
  return { actions: kept, held, notes };
}

// "Anna or Ben", "Anna, Ben or Cat".
function orList(names) {
  return names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}`;
}

// ----- Carrying them out -----

// "Anna", "Anna and Ben", "Anna, Ben and Cat", "Anna, Ben and 5 others".
function nameList(names, max = 4) {
  if (names.length <= 1) return names.join("");
  if (names.length > max) return `${names.slice(0, max - 1).join(", ")} and ${names.length - max + 1} others`;
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

// Runs the actions on a plan, in order. Returns what each one did, in plain
// words: [{ text, failed }]. Run it on a copy to preview.
function runAskActions(plan, actions) {
  const results = actions.map(a => runAskAction(plan, a));
  pruneRules(plan);
  keepATable(plan);
  return results;
}

function runAskAction(p, a) {
  const done = text => ({ text, failed: false });
  const failed = text => ({ text, failed: true });
  const guestName = id => { const f = locateGuest(p, id); return f ? f.guest.name : "someone"; };
  const tablesOf = ids => ids.map(id => findTable(p, id)).filter(Boolean);

  switch (a.type) {
    case "add_tables": {
      const last = lastTable(p);
      const shape = a.shape || (last ? last.shape : "rect");
      const seats = a.seats || (last ? last.seats.length : DEFAULT_SEATS);
      const made = Array.from({ length: a.count }, () => newTable(p, shape, seats));
      p.tables.push(...made);
      const what = a.count === 1 ? `a ${SHAPE_NAMES[shape].toLowerCase()} table` : `${a.count} ${SHAPE_NAMES[shape].toLowerCase()} tables`;
      return done(`Add ${what} with ${plural(seats, "seat")}${a.count === 1 ? "" : " each"} (${nameList(made.map(t => t.name), 3)}).`);
    }
    case "remove_tables": {
      const going = tablesOf(a.tables);
      if (!going.length) return failed("Those tables are already gone.");
      const guests = going.flatMap(guestsOf);
      p.unseated.push(...guests);
      p.tables = p.tables.filter(t => !going.includes(t));
      let text = `Remove ${nameList(going.map(t => t.name))}.`;
      if (guests.length) text += ` ${guests.length === 1 ? "Its guest goes" : `Their ${guests.length} guests go`} to the unseated list.`;
      if (keepATable(p)) text += " A plan always keeps one table, so a new, empty one takes their place.";
      return done(text);
    }
    case "clear_tables": {
      const tables = tablesOf(a.tables);
      const guests = tables.flatMap(guestsOf);
      if (!guests.length) return failed(`No one is sitting at ${nameList(tables.map(t => t.name))}.`);
      p.unseated.push(...guests);
      for (const t of tables) t.seats = t.seats.map(() => null);
      return done(`Move everyone at ${nameList(tables.map(t => t.name))} (${plural(guests.length, "guest")}) to the unseated list.`);
    }
    case "set_seats": {
      const tables = tablesOf(a.tables);
      const short = [];
      for (const t of tables) if (resizeTable(t, a.seats) !== a.seats) short.push(t);
      let text = `Give ${nameList(tables.map(t => t.name))} ${plural(a.seats, "seat")}${tables.length > 1 ? " each" : ""}.`;
      for (const t of short) text += ` ${t.name} keeps ${t.seats.length}${a.seats > MAX_SEATS ? "" : `, as ${plural(guestsOf(t).length, "person", "people")} sit there`}.`;
      return done(text);
    }
    case "set_shape": {
      const tables = tablesOf(a.tables);
      for (const t of tables) {
        t.shape = a.shape;
        if (a.shape !== "rect") delete t.ends;
      }
      return done(`Make ${nameList(tables.map(t => t.name))} ${SHAPE_NAMES[a.shape].toLowerCase()}.`);
    }
    case "rename_table": {
      const t = findTable(p, a.table);
      const old = t.name;
      t.name = a.name;
      return done(`Rename ${old} to ${a.name}.`);
    }
    case "split_evenly":
      return splitEvenly(p, a.tables, a.include_unseated);
    case "consolidate":
      return consolidateTables(p, a.count, a.keep || []);
    case "auto_seat": {
      if (!p.unseated.length) return failed("Everyone already has a seat.");
      const { seated, left } = seatUnseated(p);
      if (!seated) return failed(`There are no free seats for the ${plural(left, "unseated guest")}. Add tables or seats first.`);
      return done(`Seat ${plural(seated, "unseated guest")}, following their preferences.${left ? ` ${left} still ${left === 1 ? "needs" : "need"} a seat: there's no room.` : ""}`);
    }
    case "add_guests": {
      const t = a.table && findTable(p, a.table);
      for (const name of a.names) {
        const g = newGuest(name);
        if (t) seatGuest(t, g); else p.unseated.push(g);
      }
      return done(`Add ${a.names.length === 1 ? a.names[0] : `${a.names.length} guests (${nameList(a.names)})`} ${t ? `at ${t.name}` : "to the unseated list"}.`);
    }
    case "move_guests": {
      const t = a.table && findTable(p, a.table);
      const moving = a.guests.map(id => locateGuest(p, id)).filter(f => f && f.table !== (t || null));
      if (!moving.length) return failed(t ? `They're already at ${t.name}.` : "They're already unseated.");
      const names = moving.map(f => f.guest.name);
      for (const id of moving.map(f => f.guest.id)) {
        const f = locateGuest(p, id);
        takeOut(f);
        if (t) seatGuest(t, f.guest); else p.unseated.push(f.guest);
      }
      return done(`Move ${nameList(names)} ${t ? `to ${t.name}` : "to the unseated list"}.`);
    }
    case "swap_guests": {
      const x = locateGuest(p, a.a), y = locateGuest(p, a.b);
      if (!x.table && !y.table) return failed(`${x.guest.name} and ${y.guest.name} are both unseated, so there's nothing to swap.`);
      x.list[x.index] = y.guest;
      y.list[y.index] = x.guest;
      return done(`Swap ${x.guest.name} and ${y.guest.name}.`);
    }
    case "seat_next_to": {
      const [one, two] = [guestName(a.a), guestName(a.b)];
      if (!placeNextTo(p, a.a, a.b)) return failed(`${two} doesn't have a seat yet, so ${one} can't sit next to them.`);
      return done(`Seat ${one} next to ${two}.`);
    }
    case "delete_guests": {
      const names = a.guests.map(guestName);
      for (const id of a.guests) { const f = locateGuest(p, id); if (f) takeOut(f); }
      return done(`Delete ${nameList(names)} from the plan.`);
    }
    case "rename_guest": {
      const f = locateGuest(p, a.guest);
      const old = f.guest.name;
      f.guest.name = a.name;
      return done(`Rename ${old} to ${a.name}.`);
    }
    case "set_note": {
      const f = locateGuest(p, a.guest);
      if (a.note) f.guest.note = a.note; else delete f.guest.note;
      return done(a.note ? `Note for ${f.guest.name}: "${cleanText(a.note, 60)}".` : `Clear ${f.guest.name}'s note.`);
    }
    case "add_preference": {
      putRule(p, a.rule, a.a, a.b);
      return done(`Preference: ${guestName(a.a)} and ${guestName(a.b)} ${RULE_PHRASES[a.rule]}.`);
    }
    case "remove_preference": {
      const pair = r => (r.a === a.a && r.b === a.b) || (r.a === a.b && r.b === a.a);
      const going = p.rules.filter(r => pair(r) && (!a.rule || r.type === a.rule));
      if (!going.length) return failed(`There's no such preference for ${guestName(a.a)} and ${guestName(a.b)}.`);
      p.rules = p.rules.filter(r => !going.includes(r));
      return done(`Remove the preference for ${guestName(a.a)} and ${guestName(a.b)} to be ${nameList(going.map(r => RULE_PHRASES[r.type]))}.`);
    }
    case "set_capacity":
      p.venueCapacity = a.capacity;
      return done(a.capacity ? `Set the venue capacity to ${a.capacity}.` : "Clear the venue capacity.");
    case "rename_event":
      p.eventName = a.name;
      return done(`Rename the event to ${a.name}.`);
  }
  return failed("That isn't something the app can do yet.");
}

// ----- Sharing guests out -----

// The best of `options` for a guest: one where someone they should sit with
// already is, never one with someone they should be kept apart from (unless
// every option has one), otherwise the one `score` likes best.
function bestTableFor(plan, options, guestId, score) {
  const tableOf = id => { const found = locateGuest(plan, id); return found && found.table; };
  const partners = types => new Set(rulesFor(plan, guestId)
    .filter(r => types.includes(r.type)).map(r => tableOf(otherGuestId(r, guestId))).filter(Boolean));
  const avoid = partners(["differentTable"]);
  const want = partners(["sameTable", "nextTo"]);
  const allowed = options.filter(t => !avoid.has(t));
  const pick = allowed.length ? allowed : options;
  return pick.find(t => want.has(t)) || pick.reduce((best, t) => (score(t) > score(best) ? t : best), pick[0]);
}

// Puts a guest at a table, in the seat that best suits their preferences,
// adding a chair if it's full.
function seatBest(plan, table, guest) {
  if (!freeSeats(table)) table.seats.splice(sideRange(table)[1], 0, null);
  table.seats[bestSeatAt(plan, table, guest.id)] = guest;
}

// Guests waiting for a seat, in groups that should sit together (linked by
// "same table" or "next to" preferences), so a couple isn't split up.
function groupsIn(plan, pool) {
  const inPool = new Map(pool.map(g => [g.id, g]));
  const seen = new Set(), groups = [];
  for (const g of pool) {
    if (seen.has(g.id)) continue;
    const group = [], queue = [g];
    seen.add(g.id);
    while (queue.length) {
      const x = queue.shift();
      group.push(x);
      for (const r of rulesFor(plan, x.id)) {
        const other = inPool.get(otherGuestId(r, x.id));
        if (other && !seen.has(other.id) && (r.type === "sameTable" || r.type === "nextTo")) { seen.add(other.id); queue.push(other); }
      }
    }
    groups.push(group);
  }
  return groups;
}

// Seats waiting guests, a group at a time (biggest first, so single guests
// don't take the space a group needs), each group at one table if one has
// room for all of them. `room(table)` says how many more it can take;
// `score(table)` picks between tables when no one's partners are there yet.
// Returns the guests who didn't fit anywhere.
function placeGroups(plan, pool, tables, room, score) {
  const left = [];
  for (const group of groupsIn(plan, pool).sort((a, b) => b.length - a.length)) {
    const whole = tables.filter(t => room(t) >= group.length);
    if (whole.length) {
      const table = bestTableFor(plan, whole, group[0].id, score);
      for (const g of group) seatBest(plan, table, g);
      continue;
    }
    for (const g of group) {
      const some = tables.filter(t => room(t) > 0);
      if (some.length) seatBest(plan, bestTableFor(plan, some, g.id, score), g);
      else left.push(g);
    }
  }
  return left;
}

// Which seat at a table to move someone from when it has too many: the
// person with the fewest people there they should sit with (anyone with
// someone there they should be apart from goes first), and the last to sit
// down if it's a tie.
function seatToFree(plan, table) {
  let best = -1, bestScore = Infinity;
  table.seats.forEach((g, i) => {
    if (!g) return;
    let score = 0;
    for (const r of rulesFor(plan, g.id)) {
      const other = locateGuest(plan, otherGuestId(r, g.id));
      if (!other || other.table !== table) continue;
      score += r.type === "differentTable" ? -5 : r.type === "sameTable" || r.type === "nextTo" ? 2 : 0;
    }
    if (score <= bestScore) { best = i; bestScore = score; }
  });
  return best;
}

// Shares guests out evenly across tables (all of them if `tableIds` is
// empty), moving as few people as it can: the fullest tables keep the odd
// extra place, and only the extras move. Unseated guests join in too, if
// asked. Tables get more chairs if they need them.
function splitEvenly(p, tableIds, includeUnseated) {
  const tables = tableIds.length ? p.tables.filter(t => tableIds.includes(t.id)) : p.tables;
  const seatedHere = tables.reduce((n, t) => n + guestsOf(t).length, 0);
  const pool = includeUnseated ? p.unseated.splice(0) : [];
  const total = seatedHere + pool.length;
  if (!total) return { text: "There's no one to share out yet.", failed: true };
  const base = Math.floor(total / tables.length);
  let extra = total % tables.length;
  const target = new Map([...tables].sort((a, b) => guestsOf(b).length - guestsOf(a).length)
    .map(t => [t, base + (extra-- > 0 ? 1 : 0)]));
  const fromUnseated = pool.length;

  for (const t of tables) {
    for (let over = guestsOf(t).length - target.get(t); over > 0; over--) {
      const i = seatToFree(p, t);
      pool.push(t.seats[i]);
      t.seats[i] = null;
    }
  }
  const moved = pool.length - fromUnseated;
  const room = t => target.get(t) - guestsOf(t).length;
  p.unseated.push(...placeGroups(p, pool, tables, room, room));
  const sizes = [...new Set(target.values())].sort((a, b) => a - b).join(" or ");
  const where = tables.length === p.tables.length ? `all ${plural(tables.length, "table")}` : nameList(tables.map(t => t.name));
  if (!moved && !fromUnseated) return { text: `Everyone is already shared out evenly (${sizes} at each table).`, failed: true };
  const parts = [];
  if (moved) parts.push(`${plural(moved, "person", "people")} ${moved === 1 ? "changes" : "change"} table`);
  if (fromUnseated) parts.push(`${plural(fromUnseated, "unseated guest")} ${fromUnseated === 1 ? "gets a seat" : "get seats"}`);
  const text = `Share ${plural(total, "guest")} evenly across ${where} (${sizes} each): ${parts.join(", and ")}.`;
  return { text, failed: false };
}

// Goes down to `count` tables: keeps the ones in `keepIds`, then the
// fullest, and moves everyone from the rest onto them, near the people they
// should sit with and the emptiest tables first. Kept tables get more
// chairs if they need them.
function consolidateTables(p, count, keepIds = []) {
  if (count >= p.tables.length) return { text: `You already have ${plural(p.tables.length, "table")}.`, failed: true };
  const chosen = p.tables.filter(t => keepIds.includes(t.id));
  const rest = p.tables.filter(t => !chosen.includes(t)).sort((a, b) => guestsOf(b).length - guestsOf(a).length);
  const keep = p.tables.filter(t => [...chosen, ...rest].slice(0, count).includes(t));
  const going = p.tables.filter(t => !keep.includes(t));
  const seatsBefore = new Map(keep.map(t => [t, t.seats.length]));
  const pool = going.flatMap(guestsOf);
  p.tables = keep;
  const room = t => MAX_SEATS - guestsOf(t).length;
  const leftOver = placeGroups(p, pool, keep, room, t => -guestsOf(t).length);
  p.unseated.push(...leftOver);
  const unseated = leftOver.length;
  let text = `Go from ${going.length + keep.length} tables to ${count}: remove ${nameList(going.map(t => t.name))}.`;
  if (pool.length) text += ` ${pool.length === 1 ? "Its guest moves" : `Their ${pool.length} guests move`} to ${nameList(keep.map(t => t.name))}.`;
  const grown = keep.filter(t => t.seats.length > seatsBefore.get(t));
  if (grown.length) text += ` ${grown.map(t => `${t.name} grows to ${t.seats.length} seats`).join(", ")}.`;
  if (unseated) text += ` ${plural(unseated, "guest")} didn't fit and ${unseated === 1 ? "goes" : "go"} to the unseated list.`;
  return { text, failed: false };
}
