// Makes the files in tests/fixtures/old-saves: runs an old version of the app
// (checked out from git), builds a plan with that version's own functions,
// and saves exactly what it stored, plus its share link, backup and sample
// wedding where it had them. tests/old-saves.test.js then checks that today's
// app opens them all.
//
// Run it when the way plans are saved, shared or backed up changes, so the
// last version before the change gets a fixture:
//   node tests/fixtures/capture-old-saves.js <commit>   (one version)
//   node tests/fixtures/capture-old-saves.js            (all of them again)
// A new version needs an entry in VERSIONS below. Not run by tests/run.js.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execSync } = require('child_process');
const { chromium, serve, ROOT: REPO } = require('../common');
const { DESCRIBE_PLAN } = require('./describe-plan');

const OUT = path.join(__dirname, 'old-saves');
const D = `(${DESCRIBE_PLAN})`;

// Each version, oldest first: when, what changed, and how to build a plan
// in it (code run in the page, returning the plans it made, described).
const VERSIONS = [
  { sha: 'd76e3ac', date: '2026-10-04', label: 'First version: one plan, saved under seat-planner-v1', build: `
      renameEvent('Ana and Ben');
      const t1 = state.tables[0];
      renameTable(t1.id, 'Top Table');
      renameGuest(t1.seats[0].id, 'Ana Silva'); renameGuest(t1.seats[1].id, 'Ben Okafor');
      addTable('round'); const t2 = state.tables[1]; renameTable(t2.id, 'Friends');
      moveGuest(t1.seats[2].id, t2.id, null, 0);
      moveTable(t1.id, 400, 260);
      return [${D}(state)];` },
  { sha: '1aeea29', date: '2026-10-14', label: 'Unseated guests added, still one plan under seat-planner-v1', build: `
      renameEvent('Cara and Dev');
      const t1 = state.tables[0];
      renameGuest(t1.seats[0].id, 'Cara Jones'); renameGuest(t1.seats[1].id, 'Dev Shah');
      addTable('oval');
      moveGuest(t1.seats[3].id, null);
      changeSeats(t1.id, 2);
      return [${D}(state)];` },
  { sha: '43f6c22', date: '2026-10-18', label: 'Several events, share links, venue capacity', build: `
      renameEvent('Eve and Finn');
      const t1 = store.plan.tables[0];
      renameTable(t1.id, 'Family');
      addGuest(t1.id, 0, 'Eve Brown'); addGuest(t1.id, 1, 'Finn Murphy'); addGuest(t1.id, 3, 'Gran Brown');
      addGuest(null, null, 'Hal Unseated');
      addTable('round'); addGuest(store.plan.tables[1].id, 2, 'Ivy Green');
      setVenueCapacity(80);
      const first = ${D}(store.plan);
      store.createEvent(); renameEvent('Work party'); addGuest(store.plan.tables[0].id, 0, 'Jo Boss');
      return [first, ${D}(store.plan)];` },
  { sha: 'f500238', date: '2026-12-06', label: 'Seating preferences, notes, backups, sample wedding', build: `
      renameEvent('Kim and Lee');
      const t1 = store.plan.tables[0];
      addGuest(t1.id, 0, 'Kim Park'); addGuest(t1.id, 1, 'Lee Wong'); addGuest(t1.id, 2, 'Max Park'); addGuest(null, null, 'Nia Late');
      const g = n => allGuests(store.plan).find(x => x.name === n).id;
      setNote(g('Kim Park'), 'Vegetarian'); setNote(g('Nia Late'), 'Arrives after dinner\\nNo nuts');
      addRule('notNextTo', g('Max Park'), g('Lee Wong')); addRule('sameTable', g('Kim Park'), g('Nia Late'));
      addTable('square'); setVenueCapacity(120);
      const first = ${D}(store.plan);
      store.createEvent(); renameEvent('Birthday'); addGuest(store.plan.tables[0].id, 0, 'Olu Party');
      return [first, ${D}(store.plan)];` },
  { sha: '1e948fa', date: '2026-12-11a', label: 'Last version before end seats', build: `
      renameEvent('Pat and Quinn');
      const t1 = store.plan.tables[0];
      addGuest(t1.id, 0, 'Pat Reed'); addGuest(t1.id, 4, 'Quinn Ross'); addGuest(null, null, 'Ray Solo');
      const g = n => allGuests(store.plan).find(x => x.name === n).id;
      setNote(g('Quinn Ross'), 'Wheelchair access'); addRule('nextTo', g('Pat Reed'), g('Quinn Ross'));
      addTables(2, 'round', 10);
      return [${D}(store.plan)];` },
  { sha: 'fd719a3', date: '2026-12-11b', label: 'End seats on rectangular tables', build: `
      renameEvent('Sam and Tess');
      const t1 = store.plan.tables[0];
      addGuest(t1.id, 0, 'Sam Hill'); addGuest(t1.id, 1, 'Tess Hill'); addGuest(t1.id, 2, 'Uma Vale');
      const g = n => allGuests(store.plan).find(x => x.name === n).id;
      moveGuest(g('Sam Hill'), { tableId: t1.id, end: 'left' });
      moveGuest(g('Tess Hill'), { tableId: t1.id, end: 'right' });
      setNote(g('Uma Vale'), 'Plus one TBC');
      return [${D}(store.plan)];` },
];

async function capture(browser, version) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'seat-planner-' + version.sha + '-'));
  execSync(`git -C "${REPO}" worktree add --detach "${dir}" ${version.sha}`, { stdio: 'ignore' });
  const { server, base } = await serve(dir);
  const context = await browser.newContext();
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  try {
    await page.goto(base + '/app.html');
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await page.waitForTimeout(1500);
    const fixture = { version: version.sha, label: version.label };
    fixture.expected = await page.evaluate(`(() => { ${version.build} })()`);
    await page.waitForTimeout(500);
    fixture.localStorage = await page.evaluate(() => Object.fromEntries(
      Object.keys(localStorage).filter(k => k.startsWith('seat-planner')).map(k => [k, localStorage.getItem(k)])));
    const hasStore = await page.evaluate(() => typeof store !== 'undefined');
    if (hasStore && await page.evaluate(() => typeof createShareLink === 'function')) {
      // Share the first event made
      const name = fixture.expected[0].eventName;
      await page.evaluate(n => store.openEvent(store.events.find(e => e.name === n).id), name);
      const link = await page.evaluate(() => createShareLink(store.plan));
      fixture.shareLink = link.slice(link.indexOf('#'));
    }
    if (hasStore && await page.evaluate(() => typeof store.exportAll === 'function')) {
      fixture.backup = await page.evaluate(() => ({ app: 'seat-planner', version: 1, savedAt: new Date().toISOString(), events: store.exportAll() }));
    }
    if (fs.existsSync(path.join(dir, 'js', 'sample.js'))) {
      const sample = await context.newPage();
      await sample.goto(base + '/app.html#sample');
      await sample.waitForTimeout(1500);
      fixture.sample = await sample.evaluate(`${D}(store.plan)`);
      fixture.sampleSave = await sample.evaluate(() => localStorage.getItem('seat-planner:event:' + store.eventId));
    }
    if (errors.length) throw new Error(errors.join('\n'));
    const file = path.join(OUT, `${version.date}-${version.sha}.json`);
    fs.writeFileSync(file, JSON.stringify(fixture, null, 2) + '\n');
    console.log('Saved ' + path.relative(REPO, file));
  } finally {
    await context.close();
    server.close();
    execSync(`git -C "${REPO}" worktree remove --force "${dir}"`, { stdio: 'ignore' });
  }
}

(async () => {
  const only = process.argv[2];
  const versions = VERSIONS.filter(v => !only || v.sha.startsWith(only));
  if (!versions.length) { console.log(`No version ${only} in VERSIONS: add one first.`); process.exit(1); }
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  try {
    for (const v of versions) await capture(browser, v);
  } finally {
    await browser.close();
  }
})();
