// The Ask box's server (worker/src/ask.js), checked without calling Claude:
// the answer format Claude must follow stays simple enough for structured
// outputs, and every kind of answer turns into an action the app accepts.
const path = require('path');
const { pathToFileURL } = require('url');
const { loadApp } = require('./app-logic');

const ok = (pass, message) => console.log((pass ? 'PASS ' : 'FAIL ') + message);

(async () => {
  const ask = await import(pathToFileURL(path.join(__dirname, '..', 'worker', 'src', 'ask.js')).href);
  const app = loadApp();
  app.store.init();
  app.store.createSampleEvent();
  const plan = app.store.plan;
  const ctx = app.askContext(plan);

  // Claude's API turned down the first version ("The compiled grammar is
  // too large"): a separate schema per action, joined with anyOf, plus
  // nullable fields. The flat form has no anyOf and nothing optional.
  const schema = JSON.stringify(ask.ANSWER_SCHEMA);
  ok(!schema.includes('anyOf') && !schema.includes('"null"'), 'the answer format has no anyOf or null choices');
  const props = Object.keys(ask.ACTION_SCHEMA.properties);
  ok(props.length === ask.ACTION_SCHEMA.required.length, '...and every field of an action is required');
  ok(JSON.stringify([...ask.ACTION_TYPES].sort()) === JSON.stringify([...app.ASK_ACTIONS].sort()),
    'the server offers exactly the actions the app can carry out');
  for (const type of ask.ACTION_TYPES) {
    if (!ask.SYSTEM_PROMPT.includes(`- ${type}:`)) ok(false, `the menu in the instructions describes ${type}`);
  }
  ok(ask.ACTION_TYPES.every(type => ask.SYSTEM_PROMPT.includes(`- ${type}:`)), 'the instructions describe every action');

  // One flat answer of each kind, as Claude would send it.
  const [g1, g2] = [...ctx.refs.guests.keys()];
  const [t1, t2] = [...ctx.refs.tables.keys()];
  const blank = { tables: [], guests: [], names: [], text: '', number: 0, seats: 0, shape: 'same', rule: 'any', flag: false };
  const flat = {
    add_tables: { number: 2, seats: 10, shape: 'round' },
    remove_tables: { tables: [t1] },
    clear_tables: { tables: [t1] },
    set_seats: { tables: [t1], seats: 10 },
    set_shape: { tables: [t1], shape: 'oval' },
    rename_table: { tables: [t1], text: 'Top Table' },
    split_evenly: { flag: true },
    consolidate: { number: 2, tables: [t2] },
    auto_seat: {},
    add_guests: { names: ['Ada Lovelace'], tables: [t2] },
    move_guests: { guests: [g1], tables: [t2] },
    swap_guests: { guests: [g1, g2] },
    seat_next_to: { guests: [g1, g2] },
    delete_guests: { guests: [g1] },
    rename_guest: { guests: [g1], text: 'Sam Jones' },
    set_note: { guests: [g1], text: 'Vegan' },
    add_preference: { rule: 'differentTable', guests: [g1, g2] },
    remove_preference: { rule: 'any', guests: [g1, g2] },
    set_capacity: { number: 120 },
    rename_event: { text: 'Our wedding' },
  };
  const raw = ask.ACTION_TYPES.map(type => ask.toAppAction({ ...blank, type, ...flat[type] }));
  const { actions, dropped } = app.checkAskActions(raw, ctx.refs);
  ok(actions.length === ask.ACTION_TYPES.length && dropped === 0,
    `every kind of answer is accepted by the app (${actions.length} of ${ask.ACTION_TYPES.length}${dropped ? '; ' + dropped + ' dropped' : ''})`);

  // The empty values mean "not given".
  const add = ask.toAppAction({ ...blank, type: 'add_tables', number: 3 });
  ok(add.shape === null && add.seats === null, '"same" shape and 0 seats mean the same as the last table');
  ok(ask.toAppAction({ ...blank, type: 'move_guests', guests: [g1] }).table === null, 'moving to no table unseats');
  ok(ask.toAppAction({ ...blank, type: 'remove_preference', guests: [g1, g2] }).rule === null, '"any" rule removes any preference between two guests');
  ok(ask.toAppAction({ ...blank, type: 'set_capacity' }).capacity === null, 'capacity 0 clears it');
  ok(ask.toAppAction({ ...blank, type: 'split_evenly', flag: false }).include_unseated === false, 'split evenly can leave unseated guests out');
  ok(ask.toAppAction({ ...blank, type: 'Add_Preference', rule: 'differenttable', guests: [g1, g2] }).rule === 'differentTable',
    'action and rule names match whatever their capitals');
  ok(app.checkAskActions([ask.toAppAction({ ...blank, type: 'launch_rockets' })], ctx.refs).actions.length === 0,
    'anything not on the menu is still dropped by the app');
})().catch(err => { console.log('FAIL ' + err.stack); });
