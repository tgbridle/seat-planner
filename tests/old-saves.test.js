// Plans saved, shared or backed up by every earlier version of the app still
// open in today's app, with nothing lost. The files in fixtures/old-saves
// were made by running each old version (see fixtures/capture-old-saves.js).
const fs = require('fs');
const path = require('path');
const { isDeepStrictEqual } = require('util');
const { chromium, BASE, ok, SCREENS } = require('./common');
const { DESCRIBE_PLAN } = require('./fixtures/describe-plan');

const DIR = path.join(__dirname, 'fixtures', 'old-saves');
const fixtures = fs.readdirSync(DIR).filter(f => f.endsWith('.json')).sort()
  .map(f => ({ file: f, ...JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8')) }));

// Opens the app with only `saved` in the browser's storage (on the first
// load; reloads keep whatever the app saved since).
async function openWith(browser, options, saved, hash = '') {
  const context = await browser.newContext(options);
  await context.addInitScript(entries => {
    if (sessionStorage.getItem('test-storage-set')) return;
    sessionStorage.setItem('test-storage-set', '1');
    localStorage.clear();
    for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, value);
  }, saved);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`${BASE}/app.html${hash}`);
  await page.waitForSelector('body.ready');
  await page.waitForTimeout(300);
  return { context, page, errors };
}

const describe = page => page.evaluate(`(${DESCRIBE_PLAN})(store.plan)`);

// Same plan? If not, says what differs.
function same(got, want) {
  if (isDeepStrictEqual(got, want)) return true;
  console.log('    expected: ' + JSON.stringify(want));
  console.log('    got:      ' + JSON.stringify(got));
  return false;
}

// Opens each event by name and checks it matches. Also checks the screen
// shows its tables and guests.
async function checkEvents(page, expected, label) {
  for (const want of expected) {
    const opened = await page.evaluate(name => {
      const event = store.events.find(e => e.name === name);
      return !!event && store.openEvent(event.id);
    }, want.eventName);
    ok(opened, `${label}: "${want.eventName}" is in Your events and opens`);
    if (!opened) continue;
    await page.waitForTimeout(200);
    ok(same(await describe(page), want), `${label}: "${want.eventName}" has the same tables, guests, notes and preferences`);
    const shown = await page.evaluate(() => ({ tables: document.querySelectorAll('#room .table-wrap').length, list: document.getElementById('list').textContent }));
    const names = want.tables.flatMap(t => t.seats).concat(want.unseated).filter(Boolean);
    ok(shown.tables === want.tables.length && names.every(n => shown.list.includes(n)), `${label}: "${want.eventName}" shows every table and guest`);
  }
}

(async () => {
  const browser = await chromium.launch();

  for (const f of fixtures) {
    const label = f.file.replace('.json', '');

    // ----- Saved in the browser -----
    for (const [screen, options] of SCREENS) {
      const { context, page, errors } = await openWith(browser, options, f.localStorage);
      const tag = `${label} (${screen})`;
      ok(!(await page.evaluate(() => isDialogOpen())), `${tag}: opens straight into the plan, no welcome screen`);
      const account = JSON.parse(f.localStorage['seat-planner:account'] || 'null');
      const lastUsed = account ? account.events.find(e => e.id === account.currentEventId).name : f.expected[0].eventName;
      ok(await page.evaluate(n => store.plan.eventName === n, lastUsed), `${tag}: opens the last event used ("${lastUsed}")`);
      await checkEvents(page, f.expected, tag);
      if ('seat-planner-v1' in f.localStorage) {
        ok(await page.evaluate(() => localStorage.getItem('seat-planner-v1') === null && !!localStorage.getItem('seat-planner:account')),
          `${tag}: the old one-plan save is moved into Your events`);
      }
      await page.reload();
      await page.waitForSelector('body.ready');
      await checkEvents(page, f.expected, `${tag}, after reloading`);
      ok(errors.length === 0, `${tag}: no console errors`); if (errors.length) console.log(errors);
      await context.close();
    }

    // ----- Share link (notes and preferences are never shared) -----
    if (f.shareLink) {
      const { context, page, errors } = await openWith(browser, SCREENS[1][1], {}, f.shareLink);
      const want = { ...f.expected[0], rules: [], unseatedNotes: {}, tables: f.expected[0].tables.map(t => ({ ...t, notes: {} })) };
      ok(await page.evaluate(() => store.readOnly && !document.getElementById('viewBanner').hidden), `${label}: share link opens as view only`);
      ok(same(await describe(page), want), `${label}: share link shows the same tables and guests`);
      await page.click('#saveCopy');
      await page.waitForTimeout(300);
      ok(await page.evaluate(n => !store.readOnly && store.events.some(e => e.name === n), want.eventName), `${label}: a shared plan can be saved as your own`);
      ok(errors.length === 0, `${label}: share link, no console errors`); if (errors.length) console.log(errors);
      await context.close();
    }

    // ----- Backup file -----
    if (f.backup) {
      const { context, page, errors } = await openWith(browser, SCREENS[1][1], {});
      await page.keyboard.press('Escape'); // the welcome screen on a first visit
      await page.locator('#restoreFile').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(f.backup)) });
      await page.waitForTimeout(400);
      await checkEvents(page, f.expected, `${label}, restored from a backup`);
      ok(errors.length === 0, `${label}: backup, no console errors`); if (errors.length) console.log(errors);
      await context.close();
    }

    // ----- The sample wedding this version saved -----
    if (f.sampleSave) {
      const saved = {
        'seat-planner:account': JSON.stringify({ events: [{ id: 'sample1', name: f.sample.eventName, updatedAt: 1 }], currentEventId: 'sample1' }),
        'seat-planner:event:sample1': f.sampleSave,
      };
      const { context, page, errors } = await openWith(browser, SCREENS[1][1], saved);
      ok(same(await describe(page), f.sample), `${label}: its saved sample wedding opens unchanged`);
      ok(errors.length === 0, `${label}: sample, no console errors`); if (errors.length) console.log(errors);
      await context.close();
    }
  }

  await browser.close();
})();
