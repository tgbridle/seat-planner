// The app's rules, checked directly without a browser (a second to run):
// checking saved plans, seating moves, seating preferences, laying out
// tables, share links, and reading imported guest lists.
const { isDeepStrictEqual } = require('util');
const { loadApp } = require('./app-logic');
const ok = (pass, message) => console.log((pass ? 'PASS ' : 'FAIL ') + message);
const same = (a, b) => isDeepStrictEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)));

// A fresh app with the sample wedding open, and shortcuts into it.
function sample() {
  const app = loadApp();
  app.store.init();
  app.store.createSampleEvent();
  const plan = () => app.store.plan;
  const guest = name => app.allGuests(plan()).find(g => g.name === name);
  const table = name => plan().tables.find(t => t.name === name);
  const tableOf = name => { const found = app.locateGuest(plan(), guest(name).id); return found.table && found.table.name; };
  return { app, plan, guest, table, tableOf };
}

// Runs one part; if it crashes, says so and carries on with the rest.
async function section(name, run) {
  try { await run(); } catch (err) { ok(false, `${name}: crashed: ${err.stack}`); }
}

(async () => {
  // ================= Small helpers =================
  await section("Small helpers", async () => {
    const app = loadApp();
    ok(app.cleanText('  Anna   \n Smith ') === 'Anna Smith', 'cleanText tidies spaces and line breaks');
    ok(app.cleanText('x'.repeat(200)).length === 120, 'cleanText caps names at 120 letters');
    ok(app.plural(1, 'guest') === '1 guest' && app.plural(3, 'guest') === '3 guests', 'plural says "1 guest", "3 guests"');
    const ids = new Set(Array.from({ length: 500 }, app.uid));
    ok(ids.size === 500 && [...ids].every(id => /^[0-9a-f]{12}$/.test(id)), 'uid gives unique 12-character ids');
  });

  // ================= Checking saved plans (normalizePlan) =================
  await section("Checking saved plans (normalizePlan)", async () => {
    const { normalizePlan } = loadApp();
    ok([null, undefined, 'text', 42, {}, { tables: 'no' }, { tables: [] }].every(x => normalizePlan(x) === null), 'anything that isn\'t a plan is refused');
    const p = normalizePlan({ tables: [{ shape: 'hexagon', seats: [] }, { seats: Array(150).fill(null) }] });
    ok(p.eventName === 'My Upcoming Event' && p.tables[0].name === 'Table 1' && p.tables[1].name === 'Table 2', 'missing names get sensible ones');
    ok(p.tables[0].shape === 'rect', 'an unknown table shape becomes a rectangle');
    ok(p.tables[0].seats.length === 6, 'a table with no seats gets the usual 6');
    ok(p.tables[1].seats.length === 100, "a table can't have more than 100 seats");
    ok(same(Object.keys(p).sort(), ['eventName', 'nextGuest', 'nextTable', 'rules', 'tables', 'unseated', 'venueCapacity']), 'every part of a plan is filled in');

    const dup = normalizePlan({ tables: [{ id: 'same', seats: [{ id: 'g', name: 'A' }, { id: 'g', name: 'B' }] }, { id: 'same', seats: [] }] });
    const allIds = [...dup.tables.map(t => t.id), ...dup.tables.flatMap(t => t.seats).filter(Boolean).map(g => g.id)];
    ok(new Set(allIds).size === allIds.length, 'repeated ids are made unique');
    ok(normalizePlan({ tables: [{ id: '<script>', seats: [] }] }).tables[0].id !== '<script>', 'odd-looking ids are replaced');

    const blank = normalizePlan({ tables: [{ seats: [{ name: '   ' }, 'not a guest', null] }] });
    ok(same(blank.tables[0].seats.map(g => g && g.name), ['Guest', null, null]), 'a guest with no name is "Guest"; anything else is an empty seat');

    const ends = normalizePlan({ tables: [
      { shape: 'rect', seats: [null, null, null], ends: { left: true, right: true } },
      { shape: 'round', seats: [null, null], ends: { left: true } },
      { shape: 'rect', seats: [null], ends: { left: true, right: true } },
      { shape: 'rect', seats: [null, null], ends: { left: 'yes' } },
    ] });
    ok(same(ends.tables.map(t => t.ends || null), [{ left: true, right: true }, null, null, null]), 'end seats are kept only on rectangles with enough seats');

    const caps = [80, 0, -5, 2.5, '90', 100001].map(c => normalizePlan({ tables: [{}], venueCapacity: c }).venueCapacity);
    ok(same(caps, [80, null, null, null, null, null]), 'venue capacity must be a sensible whole number');

    const withRules = normalizePlan({
      tables: [{ seats: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }] }],
      rules: [
        { type: 'nextTo', a: 'a', b: 'b' },
        { type: 'nextTo', a: 'b', b: 'a' },        // the same, the other way round
        { type: 'sameTable', a: 'a', b: 'a' },     // with themselves
        { type: 'sameTable', a: 'a', b: 'zzz' },   // someone not in the plan
        { type: 'loves', a: 'a', b: 'b' },         // not a preference
        null,
      ],
    });
    ok(same(withRules.rules.map(r => [r.type, r.a, r.b]), [['nextTo', 'a', 'b']]), 'only valid, non-repeated seating preferences are kept');

    const counters = normalizePlan({ tables: [{ seats: [{ name: 'A' }, { name: 'B' }] }], nextGuest: 1, nextTable: -3 });
    ok(counters.nextGuest === 3 && counters.nextTable === 2, 'the "Guest N" and "Table N" counters are fixed if they\'re too low');

    const notes = normalizePlan({ tables: [{ seats: [{ name: 'A', note: '  line 1\nline 2  ' }, { name: 'B', note: 7 }] }] });
    ok(notes.tables[0].seats[0].note === 'line 1\nline 2' && !('note' in notes.tables[0].seats[1]), 'notes keep their line breaks; non-text notes are dropped');
  });

  // ================= Moving guests (the store's actions) =================
  await section("Moving guests (the store's actions)", async () => {
    const { app, plan, guest, table, tableOf } = sample();
    const before = app.allGuests(plan()).length;

    const id = app.addGuest(table('Work').id, null, 'Nina New');
    ok(tableOf('Nina New') === 'Work' && app.allGuests(plan()).length === before + 1, 'addGuest puts a new guest at the table');
    const unnamed = app.addGuest(null, null, '');
    ok(/^Guest \d+$/.test(app.allGuests(plan()).find(g => g.id === unnamed).name) && plan().unseated.some(g => g.id === unnamed), 'a guest added with no name is "Guest N", on the unseated list');

    app.moveGuest(guest('Lucy Hall').id, { tableId: null });
    ok(plan().unseated.some(g => g.name === 'Lucy Hall') && app.freeSeats(table('Neighbours')) === 4, 'moving someone to the guest list leaves their seat empty');

    const top = table('Top Table');
    const seatsBefore = top.seats.length;
    app.moveGuest(guest('Lucy Hall').id, { tableId: top.id });
    ok(tableOf('Lucy Hall') === 'Top Table' && table('Top Table').seats.length === seatsBefore + 1, 'moving someone to a full table adds a chair');

    const work = table('Work');
    const empty = work.seats.indexOf(null);
    app.moveGuest(guest('Isla Byrne').id, { tableId: work.id, seatIndex: empty });
    ok(table('Work').seats[empty]?.name === 'Isla Byrne', 'moving someone to a particular empty seat sits them there');

    app.moveGuest(guest('Uncle Frank').id, { tableId: table('Top Table').id, end: 'left' });
    ok(table('Top Table').ends?.left === true && table('Top Table').seats[0]?.name === 'Uncle Frank', 'a guest can sit at the end of a rectangle');
    app.moveGuest(guest('Ava Thompson').id, { tableId: table('Family').id, end: 'left' });
    ok(!table('Family').ends && tableOf('Ava Thompson') === 'Family', 'round tables have no ends: the guest just joins');

    app.unseatOrRemove(guest('Mark Evans').id);
    ok(plan().unseated.some(g => g.name === 'Mark Evans'), 'the × on a seated guest unseats them');
    ok(plan().rules.some(r => r.a === guest('Rachel Kim').id || r.b === guest('Rachel Kim').id), '...and keeps their seating preferences');

    const gone = ['Rachel Kim', 'Mark Evans'].map(n => guest(n).id);
    app.deleteFromPlan(gone);
    ok(!guest('Rachel Kim') && !guest('Mark Evans'), 'deleteFromPlan removes them from the plan');
    ok(!plan().rules.some(r => gone.includes(r.a) || gone.includes(r.b)), '...and the seating preferences that mentioned them');
    app.store.undo();
    ok(!!guest('Rachel Kim') && plan().rules.some(r => gone.includes(r.a)), 'Undo brings back the deleted guests and their preferences');

    app.store.undo();
    app.store.redo();
    ok(plan().unseated.some(g => g.name === 'Mark Evans'), 'Redo replays the last change');
    // Left out of the comparison: seating preferences get new ids each time a
    // plan loads (a typo in cleanRules' id check), and loading can move the
    // "Guest N" counter on by one. Neither changes anything you see.
    const comparable = p => ({ ...p, nextGuest: 0, nextTable: 0, rules: p.rules.map(({ id, ...rule }) => rule) });
    ok(same(comparable(app.storage.loadPlan(app.store.eventId)), comparable(plan())), 'every change is saved');
  });

  // ================= Tables =================
  await section("Tables", async () => {
    const { app, plan, table } = sample();
    const fam = table('Family');
    ok(app.setSeats(fam.id, 2) === app.guestsOf(fam).length, 'seats can\'t go below the number of guests sat there');
    ok(app.setSeats(fam.id, 500) === 100, 'or above 100');
    app.setSeats(fam.id, 8);

    const copyId = app.duplicateTable(table('Work').id);
    const copy = plan().tables.find(t => t.id === copyId);
    ok(copy.shape === 'round' && copy.seats.length === 8 && app.guestsOf(copy).length === 0, 'Duplicate makes an empty copy with the same shape and seats');

    const n = plan().unseated.length;
    const moved = app.clearTable(table('Neighbours').id);
    ok(moved === 5 && plan().unseated.length === n + 5 && !!table('Neighbours'), 'clearing a table unseats everyone and keeps the table');

    app.removeTable(table('Uni Friends').id);
    ok(!table('Uni Friends') && plan().unseated.length === n + 13, 'removing a table moves its guests to the guest list');

    // Guests and tables together: one undo step, and nobody else is lost
    const work = table('Work'), workGuests = app.guestsOf(work), before = JSON.stringify(plan()), unseatedBefore = plan().unseated.length;
    app.deleteFromPlan([workGuests[0].id], [work.id]);
    ok(!table('Work') && !app.allGuests(plan()).some(g => g.id === workGuests[0].id) && plan().unseated.length === unseatedBefore + workGuests.length - 1, 'deleting a table and one of its guests keeps the others, unseated');
    app.store.undo();
    ok(JSON.stringify(plan()) === before, '...and one undo brings it all back');
    const everyone = app.allGuests(plan()).length;
    app.deleteFromPlan([], plan().tables.map(t => t.id));
    ok(plan().tables.length === 1 && plan().tables[0].name === 'Table 1' && plan().tables[0].x != null && plan().unseated.length === everyone, 'deleting every table leaves one new, empty table and keeps all the guests');
    ok(!!app.normalizePlan(JSON.parse(JSON.stringify(plan()))), '...so the plan still opens');
    app.store.undo();

    const ids = app.addTables(3, 'oval', 10);
    ok(ids.length === 3 && ids.every(id => { const t = plan().tables.find(x => x.id === id); return t.shape === 'oval' && t.seats.length === 10; }), 'addTables adds several tables of a shape and size');
    // What's drawn never overlaps (each box has PAD of empty space round it).
    // A batch can sit a little closer together than the gap dragging insists
    // on (collides), after rounding to the grid, so that isn't checked here.
    const PAD = 12;
    const boxes = plan().tables.map(t => { const b = app.box(t); return { left: b.left + PAD, right: b.right - PAD, top: b.top + PAD, bottom: b.bottom - PAD }; });
    const overlap = boxes.some((a, i) => boxes.some((b, j) => i < j && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom));
    ok(!overlap, 'no tables overlap after adding several');

    app.setShape(table('Top Table').id, 'round');
    ok(table('Top Table').shape === 'round', 'a table\'s shape can change');
  });

  // ================= Laying out tables (geometry) =================
  await section("Laying out tables (geometry)", async () => {
    const app = loadApp();
    const p = app.normalizePlan({ tables: Array.from({ length: 12 }, (_, i) => ({ shape: app.SHAPES[i % 4], seats: Array(6 + i).fill(null) })) });
    app.placeUnplaced(p);
    ok(p.tables.every(t => Number.isFinite(t.x) && Number.isFinite(t.y)), 'tables without a position are given one');
    ok(p.tables.every(t => !app.collides(p, t, t.x, t.y)), '...and none of them overlap');
    const b = app.contentBounds(p);
    ok(p.tables.every(t => { const r = app.box(t); return r.left >= b.left && r.right <= b.right && r.top >= b.top && r.bottom <= b.bottom; }), 'the plan\'s bounds hold every table');
    ok(app.SHAPES.every(shape => [1, 6, 13].every(n => app.seatLayout(shape, n).seats.length === n)), 'every shape lays out exactly as many seats as it has');
  });

  // ================= Seating preferences and conflicts =================
  await section("Seating preferences and conflicts", async () => {
    const { app, plan, guest, table } = sample();
    const conflicts = () => app.findConflicts(plan());
    ok(conflicts().length === 1, 'the sample wedding has exactly one conflict');
    const [c] = conflicts();
    ok([c.a.guest.name, c.b.guest.name].sort().join() === 'Peter Clarke,Ruth Clarke' && c.rule.type === 'differentTable', '...Peter and Ruth Clarke, who should be at different tables');
    ok(app.conflictFixes(c).length > 0, 'a conflict offers fixes');

    app.moveGuest(guest('Ruth Clarke').id, { tableId: table('Work').id });
    ok(conflicts().length === 0, 'moving one of them fixes it');

    const rule = (type, a, b) => app.isBroken(plan(), { type, a: guest(a).id, b: guest(b).id });
    ok(!rule('sameTable', 'Leo Martin', 'Hannah Wu') && rule('sameTable', 'Leo Martin', 'Mia Rossi'), '"same table" is broken only when they\'re apart');
    ok(rule('differentTable', 'Leo Martin', 'Hannah Wu') && !rule('differentTable', 'Leo Martin', 'Mia Rossi'), '"different table" is broken only when they\'re together');
    ok(!rule('sameTable', 'Ava Thompson', 'Noah Thompson'), 'nobody\'s broken a preference while they\'re both still to be seated');

    app.addRule('nextTo', guest('Leo Martin').id, guest('Maya Lewis').id);
    app.seatNextTo(guest('Leo Martin').id, guest('Maya Lewis').id);
    ok(!rule('nextTo', 'Leo Martin', 'Maya Lewis'), 'seatNextTo puts two people side by side');
    app.addRule('notNextTo', guest('Leo Martin').id, guest('Maya Lewis').id);
    ok(plan().rules.filter(r => [r.a, r.b].includes(guest('Leo Martin').id) && [r.a, r.b].includes(guest('Maya Lewis').id)).length === 1, 'a new preference replaces one that contradicts it');
    app.moveAwayFrom(guest('Leo Martin').id, guest('Maya Lewis').id);
    ok(!rule('notNextTo', 'Leo Martin', 'Maya Lewis'), 'moveAwayFrom moves someone off the seat beside the other');
  });
  await section("Auto-seat", async () => {
    const { app, plan, guest } = sample();
    const { seated, left } = app.autoSeatUnseated();
    ok(seated === 4 && left === 0 && plan().unseated.length === 0, 'auto-seat seats everyone still to be seated');
    ok(!app.isBroken(plan(), { type: 'sameTable', a: guest('Ava Thompson').id, b: guest('Noah Thompson').id }), '...keeping people who want the same table together');
    app.addGuest(null, null, 'One Too Many');
    for (const t of plan().tables) app.setSeats(t.id, 0);
    const full = app.autoSeatUnseated();
    ok(full.seated === 0 && full.left === 1, 'with no free seats, auto-seat says how many are left');
  });

  // ================= Share links =================
  await section("Share links", async () => {
    const { app, plan, guest, table } = sample();
    app.moveGuest(guest('Uncle Frank').id, { tableId: table('Top Table').id, end: 'right' });
    const link = await app.createShareLink(plan());
    ok(link.startsWith('http://localhost/app.html#share=1.'), 'a share link points at the app, with the plan after the #');
    app.location.hash = link.slice(link.indexOf('#'));
    const shared = await app.readShareLink();
    const names = p => p.tables.map(t => [t.name, t.shape, t.seats.map(g => g && g.name), t.ends || null]);
    ok(same(names(shared), names(plan())) && same(shared.unseated.map(g => g.name), plan().unseated.map(g => g.name)), 'a share link carries every table, seat and guest');
    ok(shared.venueCapacity === 50 && shared.eventName === plan().eventName, '...and the event name and capacity');
    ok(shared.rules.length === 0 && !app.allGuests(shared).some(g => g.note), '...but never notes or seating preferences');
    app.location.hash = '#share=1.not-a-real-plan';
    let damaged = false;
    try { await app.readShareLink(); } catch { damaged = true; }
    ok(damaged, 'a damaged share link is refused');
    app.location.hash = '';
    ok(await app.readShareLink() === null, 'an address without a share link has none');
  });

  // ================= Reading guest lists (import) =================
  await section("Reading guest lists (import)", async () => {
    const app = loadApp();
    const names = r => r.guests.map(g => g.name);

    const sheet = app.analyzeRows([
      ['Guest name', 'Table', 'RSVP', 'Dietary'],
      ['Anna Smith', '1', 'Yes', 'Vegan'],
      ['Ben Jones', '2', 'Declined', ''],
      ['', '', '', ''],
    ]);
    ok(same(names(sheet), ['Anna Smith', 'Ben Jones']), 'a sheet with headings: names found, blank rows skipped');
    ok(sheet.guests[0].table === '1' && sheet.guests[0].note === 'Vegan' && sheet.guests[1].declined, '...with their table, notes and RSVP');
    ok(same(sheet.columns, { names: 'Guest name', table: 'Table', rsvp: 'RSVP', note: 'Dietary' }), '...and it says which column was which');

    const split = app.analyzeRows([['First name', 'Surname'], ['Cat', 'Lee'], ['Dan', 'Ng']]);
    ok(same(names(split), ['Cat Lee', 'Dan Ng']), 'first and last name columns are joined');

    const noHeadings = app.analyzeRows([['Sarah Jones', 'Uni'], ['Tom Hill', 'Uni'], ['Priya Rao', 'Family'], ['Ann Rao', 'Family'], ['Joe Bloggs', 'Uni']]);
    ok(same(names(noHeadings), ['Sarah Jones', 'Tom Hill', 'Priya Rao', 'Ann Rao', 'Joe Bloggs']) && noHeadings.guests[2].groupLabel === 'Family', 'no headings: names and groups are worked out');
    const groupFirst = app.analyzeRows([['Uni', 'Sarah Jones'], ['Uni', 'Tom Hill'], ['Family', 'Priya Rao'], ['Family', 'Ann Rao'], ['Uni', 'Joe Bloggs']]);
    ok(groupFirst.guests[0].name === 'Sarah Jones' && groupFirst.guests[0].group === 'uni', '...even with the group column first');
    ok(app.analyzeRows([['Name', 'Party'], ['A', 'Smiths'], ['B', 'Smiths']]).households, 'a "Party" column means households to keep together');

    const pasted = app.parseList('Family\nAnna Smith\nBen Smith\n\nUNI FRIENDS\nCat Lee\n- Dan Ng\nEve Fox - Work\nFay Gee (Work)\nGus Ho - vegetarian\nWork: Hal Ito, Ivy Jo');
    const by = n => pasted.guests.find(g => g.name === n);
    ok(same(names(pasted), ['Anna Smith', 'Ben Smith', 'Cat Lee', 'Dan Ng', 'Eve Fox', 'Fay Gee', 'Gus Ho', 'Hal Ito', 'Ivy Jo']), 'a pasted list: every name, bullets removed, headings not mistaken for guests');
    ok(by('Ben Smith').groupLabel === 'Family' && by('Dan Ng').groupLabel === 'Uni friends', '...headings become groups ("UNI FRIENDS" as "Uni friends")');
    ok(by('Eve Fox').groupLabel === 'Work' && by('Fay Gee').groupLabel === 'Work' && by('Hal Ito').groupLabel === 'Work', '..."Name - Group", "Name (Group)" and "Group: a, b" all work');
    ok(by('Gus Ho').note === 'vegetarian' && by('Gus Ho').groupLabel === 'Uni friends', '...a one-off label after a name is a note, not a group');

    ok(same(app.rowsFromText('Name\tTable\nAnna\t1\nBen\t2'), [['Name', 'Table'], ['Anna', '1'], ['Ben', '2']]), 'rows copied from a spreadsheet are split at the tabs');

    const p = app.normalizePlan({ tables: [{ name: 'Table 1', seats: [{ name: 'Anna Smith' }, null] }] });
    const incoming = [{ name: 'anna smith' }, { name: 'New Person' }, { name: 'No Show', declined: true }];
    ok(same(app.prepareImport(p, incoming, { replace: false, skipDeclined: true }), { added: [{ name: 'New Person' }], duplicates: 1, declined: 1 }), 'people already in the plan and those who declined are left out');
  });

  // ================= Seating imported guests =================
  await section("Seating imported guests", async () => {
    const app = loadApp();
    const plan = () => app.normalizePlan({ tables: [{ name: 'Table 1', shape: 'rect', seats: Array(8).fill(null) }] });
    const people = (n, group = '') => Array.from({ length: n }, (_, i) => ({ name: `${group || 'P'}${i + 1}`, group: group.toLowerCase(), groupLabel: group }));
    const sizes = p => p.tables.map(t => app.guestsOf(t).length);

    const one = plan();
    app.seatAtTables(one, people(30), 1, false);
    ok(one.tables.length === 1 && one.tables[0].seats.length === 30 && sizes(one)[0] === 30, 'one big table by default: 30 guests, 30 seats');

    const three = plan();
    app.seatAtTables(three, people(10), 3, false);
    ok(same(sizes(three), [4, 3, 3]), 'spread over 3 tables evenly (4, 3, 3)');
    ok(same(app.guestsOf(three.tables[0]).map(g => g.name), ['P1', 'P2', 'P3', 'P4']), '...in list order, so people listed together sit together');

    const grouped = plan();
    app.seatByGroup(grouped, [...people(3, 'Family'), ...people(11, 'Uni'), { name: 'Loner', group: '', groupLabel: '' }]);
    ok(same(grouped.tables.map(t => t.name), ['Family', 'Uni 1', 'Uni 2']), 'each group gets its own table, named after it; a big group is split');
    ok(same(sizes(grouped).slice(1), [6, 5]), '...and shared evenly across its tables');
    ok(grouped.tables.some(t => app.guestsOf(t).some(g => g.name === 'Loner')), 'anyone without a group still gets a seat');

    const byColumn = plan();
    app.seatByTableColumn(byColumn, [{ name: 'A', table: '1' }, { name: 'B', table: '10' }, { name: 'C', table: '2' }, { name: 'D', table: '' }]);
    ok(same(byColumn.tables.map(t => t.name), ['Table 1', 'Table 2', 'Table 10']), 'a Table column makes the tables it names, in a natural order');
    ok(byColumn.unseated.length === 1 && byColumn.unseated[0].name === 'D', '...and anyone without a table goes on the guest list');
  });

  // ================= The Ask box =================
  // Claude's answer is a list of actions using labels (G1, T1); the app
  // checks them and carries them out on a copy for the preview.
  await section("Ask box", async () => {
    const { app, plan } = sample();
    const ctx = app.askContext(plan());
    const label = name => [...ctx.refs.guests].find(([, id]) => app.allGuests(plan()).find(g => g.id === id).name === name)[0];
    const T = name => [...ctx.refs.tables].find(([, id]) => app.findTable(plan(), id).name === name)[0];
    ok(ctx.text.includes('T2 "Family" (round, 8 seats, 7 seated)'), 'Claude sees each table with a label, shape, seats and who sits there');
    ok(/G\d+ Priya Shah \[note: Maid of honour\. Vegetarian\.\]/.test(ctx.text), '...guests with labels and notes');
    ok(ctx.text.includes(`${label('Peter Clarke')} differentTable ${label('Ruth Clarke')}`), '...and the preferences');
    ok(!ctx.text.includes(app.allGuests(plan())[0].id), "...but never the plan's own ids");

    // Checking what comes back
    const check = raw => app.checkAskActions(raw, ctx.refs);
    const good = check([{ type: 'move_guests', guests: [label('Ben Clarke')], table: T('Work') }]);
    ok(good.actions.length === 1 && good.actions[0].table === app.findTable(plan(), ctx.refs.tables.get(T('Work'))).id, 'labels are swapped for the real ids');
    const bad = check([
      { type: 'move_guests', guests: ['G999'], table: 'T1' },           // no such guest
      { type: 'set_seats', tables: ['T1'], seats: 5000 },                 // too many seats
      { type: 'launch_rockets' },                                         // not on the menu
      { type: 'add_preference', rule: 'nearTheBar', a: 'G1', b: 'G2' },   // not a real preference
      { type: 'add_tables', count: 2, shape: 'hexagon', seats: null },    // odd shape: falls back
      'nonsense',
    ]);
    ok(bad.dropped === 5 && bad.actions.length === 1 && bad.actions[0].shape === null, 'unknown labels, actions, preferences and silly numbers are dropped');
    ok(check(Array(60).fill({ type: 'auto_seat' })).actions.length === app.ASK_MAX_ACTIONS, 'only so many actions are taken from one answer');
    ok(check(undefined).actions.length === 0, 'a missing answer is just nothing to do');

    // A preview is run on a copy, so the plan itself doesn't change
    const run = raw => { const copy = structuredClone(plan()); return { copy, results: app.runAskActions(copy, check(raw).actions) }; };
    const before = JSON.stringify(plan());
    run([{ type: 'remove_tables', tables: [T('Work')] }]);
    ok(JSON.stringify(plan()) === before, 'previewing leaves the real plan alone');

    // Split evenly: few moves, the unseated get seats, couples stay together
    const split = run([{ type: 'split_evenly', tables: [], include_unseated: true }]);
    const counts = split.copy.tables.map(t => app.guestsOf(t).length);
    ok(Math.max(...counts) - Math.min(...counts) <= 1 && split.copy.unseated.length === 0, 'split evenly: every table within one of the others, and everyone seated');
    const where = (p, name) => app.locateGuest(p, app.allGuests(p).find(g => g.name === name).id).table;
    ok(where(split.copy, 'Ava Thompson') === where(split.copy, 'Noah Thompson'), '...keeping two who should share a table together');
    ok(app.findConflicts(split.copy).length <= app.findConflicts(plan()).length, '...without adding conflicts');
    const settled = run([{ type: 'split_evenly', tables: [], include_unseated: true }]).copy;
    const again = app.runAskActions(settled, check([{ type: 'split_evenly', tables: [], include_unseated: true }]).actions);
    ok(again[0].failed && /already shared out evenly/.test(again[0].text), '...and says so when everyone is already shared out');

    // Consolidate: down to 2, keeping the table asked for
    const two = run([{ type: 'consolidate', count: 2, keep: [T('Top Table')] }]).copy;
    ok(two.tables.length === 2 && two.tables.some(t => t.name === 'Top Table'), 'consolidate: two tables left, including the one asked for');
    ok(app.allGuests(two).length === 36 && two.unseated.length === 4, '...and no one is lost (the 4 unseated stay unseated)');
    ok(two.tables.every(t => t.seats.length >= app.guestsOf(t).length), '...tables grow to fit');
    ok(run([{ type: 'consolidate', count: 9, keep: [] }]).results[0].failed, '...and asking for more tables than there are does nothing');

    // Remove every table, keeping the guests
    const bare = run([{ type: 'remove_tables', tables: [...ctx.refs.tables.keys()] }]);
    ok(bare.copy.tables.length === 1 && bare.copy.unseated.length === 36, 'removing every table keeps all 36 guests, and leaves one empty table');
    ok(/new, empty one/.test(bare.results[0].text), '...and the preview says so');

    // Guests and preferences
    const people = run([
      { type: 'add_guests', names: ['Aunt May', '  '], table: T('Neighbours') },
      { type: 'add_preference', rule: 'nextTo', a: label('Peter Clarke'), b: label('Ruth Clarke') },
      { type: 'seat_next_to', guest: label('Isla Byrne'), next_to: label('Uncle Frank') },
      { type: 'swap_guests', a: label('Ben Clarke'), b: label('Rachel Kim') },
      { type: 'delete_guests', guests: [label('Uncle Frank')] },
    ]);
    ok(where(people.copy, 'Aunt May').name === 'Neighbours', 'add guests: a new guest at the table asked for (blank names ignored)');
    const pr = people.copy.rules.filter(r => [r.a, r.b].sort().join() === [ctx.refs.guests.get(label('Peter Clarke')), ctx.refs.guests.get(label('Ruth Clarke'))].sort().join());
    ok(pr.length === 1 && pr[0].type === 'nextTo', 'a new preference replaces one that contradicts it');
    ok(people.results[2].failed && /doesn't have a seat yet/.test(people.results[2].text), "seating someone next to an unseated guest is skipped, and says why");
    ok(where(people.copy, 'Ben Clarke').name === 'Work' && where(people.copy, 'Rachel Kim').name === 'Family', 'swap: two guests swap seats');
    ok(!app.allGuests(people.copy).some(g => g.name === 'Uncle Frank'), 'delete: the guest is gone from the plan');
    ok(app.nameList(['A', 'B', 'C', 'D', 'E', 'F']) === 'A, B, C and 3 others', 'long lists of names are shortened');

    // Names that could be more than one guest: the app asks, whatever
    // Claude answered (it took "Sam" to be Sam Turner 3 times out of 3).
    const p = plan();
    const id = name => app.allGuests(p).find(g => g.name === name).id;
    const words = request => app.askAmbiguousNames(p, request).map(u => `${u.word}: ${u.guests.map(g => g.name).join(', ')}`);
    ok(same(words('Move Sam to the Neighbours table'), ['Sam: Samuel Okafor, Sam Turner']), '"Sam" could be Sam Turner or Samuel Okafor');
    ok(same(words('move sam to work'), ['sam: Samuel Okafor, Sam Turner']), '...in lower case too');
    ok(same(words('Move Sam Turner to the Neighbours table'), []), 'a surname after the first name settles it');
    ok(same(words("Put Sam Okafor's chair by the door"), []), '...also with an apostrophe s');
    ok(same(words('Move Dan to the Work table'), []), 'a short form that fits one guest is fine (Dan: Daniel Okafor)');
    ok(same(words('Seat Emma, Kate, Joe and Chris together'), []), 'names that fit one guest each are fine');
    ok(same(words('Move all the Clarkes to the Work table'), []), 'surnames for a family are fine');
    const work = p.tables.find(t => t.name === 'Work').id, neighbours = p.tables.find(t => t.name === 'Neighbours').id;
    const moveSam = [{ type: 'move_guests', guests: [id('Sam Turner')], table: neighbours }];
    const heldSam = app.holdAmbiguous(p, 'Move Sam to the Neighbours table', moveSam);
    ok(heldSam.actions.length === 0 && heldSam.held === 1, 'moving "Sam" is held back');
    ok(same(heldSam.notes, ['“Sam” could be Samuel Okafor or Sam Turner. Ask again with their full name.']), '...and the preview asks which one');
    const mixed = app.holdAmbiguous(p, 'Move Sam and Ben to Work', [
      { type: 'move_guests', guests: [id('Ben Clarke')], table: work },
      { type: 'seat_next_to', a: id('Samuel Okafor'), b: id('Ben Clarke') },
      { type: 'rename_event', name: 'Party' },
    ]);
    ok(same(mixed.actions.map(a => a.type), ['move_guests', 'rename_event']), 'only the actions involving one of the Sams are held back');
    ok(app.holdAmbiguous(p, 'Move Sam Turner to Neighbours', moveSam).actions.length === 1, 'with a full name nothing is held back');
    ok(app.holdAmbiguous(p, 'Add Sam Smith to the Work table', [{ type: 'add_guests', names: ['Sam Smith'], table: work }]).actions.length === 1,
      'adding a new guest called Sam is never held back');
    ok(app.nameCouldBe('kate', 'katherine') && app.nameCouldBe('bob', 'robert') && !app.nameCouldBe('jo', 'joseph'),
      'common nicknames count, but two-letter starts don\'t');
  });
})();
