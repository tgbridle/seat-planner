const BASE = process.env.BASE_URL || 'http://localhost:8080';
const OUT = require('path').join(__dirname, 'output') + '/';
const { chromium, devices } = require('playwright');
const ok = (c, m) => console.log((c ? 'PASS ' : 'FAIL ') + m);
(async () => {
  const b = await chromium.launch();
  for (const n of ['mobile', 'desktop']) {
    const c = await b.newContext(n === 'mobile' ? { ...devices['Pixel 7'] } : { viewport: { width: 1400, height: 900 } });
    const p = await c.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
    await p.goto(BASE + '/app.html#sample'); await p.waitForSelector('body.ready'); await p.waitForTimeout(600);
    const tap = loc => n === 'mobile' ? loc.tap() : loc.click();
    if (n === 'mobile') { await p.click('#listTab'); await p.waitForTimeout(300); }
    const total = () => p.evaluate(() => allGuests(store.plan).length);
    const t0 = await total();
    await tap(p.locator('.list-tools button', { hasText: 'Select' })); await p.waitForTimeout(200);
    ok(await p.locator('.row.pickable').count() === t0, `${n}: Select mode shows a tick box on all ${t0} names`);
    await tap(p.locator('.row', { hasText: 'Tom Reid' })); await tap(p.locator('.row', { hasText: 'Lucy Hall' }));
    await p.waitForTimeout(200);
    ok((await p.locator('.select-bar').innerText()).includes('2 selected'), `${n}: two ticked, bar says so`);
    if (n === 'mobile') await p.screenshot({ path: OUT + 'sel-mode-phone.png' });
    const barBox = await p.locator('.select-bar').boundingBox(); const vh = p.viewportSize().height;
    ok(barBox.y + barBox.height <= vh + 1 && barBox.y > vh * 0.6, `${n}: delete bar sits at the bottom of the screen (${Math.round(barBox.y)}/${vh})`);
    await tap(p.locator('.select-bar button', { hasText: 'Delete 2 guests' })); await p.waitForTimeout(300);
    const dlg = await p.locator('#dialog').innerText();
    ok(/Delete 2 guests\?/.test(dlg) && /Tom Reid and Lucy Hall/.test(dlg), `${n}: warning names them: ${dlg.replace(/\n+/g, ' | ')}`);
    if (n === 'mobile') await p.screenshot({ path: OUT + 'sel-confirm-phone.png' });
    await p.locator('#dialog button', { hasText: 'Cancel' }).click(); await p.waitForTimeout(200);
    ok(await total() === t0 && await p.locator('.row.picked').count() === 2, `${n}: Cancel deletes nobody, ticks kept`);
    await tap(p.locator('.select-bar button', { hasText: 'Delete 2 guests' })); await p.waitForTimeout(300);
    await p.locator('#dialog button', { hasText: 'Delete 2 guests' }).click(); await p.waitForTimeout(300);
    ok(await total() === t0 - 2 && !(await p.evaluate(() => document.body.classList.contains('selecting'))), `${n}: deleted 2, select mode closed`);
    ok((await p.locator('#toast').innerText()).includes('Deleted 2 guests'), `${n}: toast with undo`);
    await p.evaluate(() => store.undo()); await p.waitForTimeout(200);
    ok(await total() === t0, `${n}: undo brings both back`);
    // whole list
    await tap(p.locator('.list-tools button', { hasText: 'Select' })); await p.waitForTimeout(150);
    await tap(p.locator('.list-tools button', { hasText: 'Select all' })); await p.waitForTimeout(150);
    await tap(p.locator('.select-bar button.danger')); await p.waitForTimeout(300);
    const d2 = await p.locator('#dialog').innerText();
    ok(/Delete the whole guest list\?/.test(d2) && /Delete everyone/.test(d2), `${n}: whole list warning: ${d2.replace(/\n+/g, ' | ')}`);
    if (n === 'mobile') await p.screenshot({ path: OUT + 'sel-all-phone.png' });
    await p.locator('#dialog button', { hasText: 'Delete everyone' }).click(); await p.waitForTimeout(300);
    const after = await p.evaluate(() => ({ g: allGuests(store.plan).length, t: store.plan.tables.length, r: store.plan.rules.length }));
    ok(after.g === 0 && after.t > 0 && after.r === 0, `${n}: everyone deleted, tables kept ${JSON.stringify(after)}`);
    await p.evaluate(() => store.undo()); await p.waitForTimeout(200);
    ok(await total() === t0, `${n}: undo restores the whole list`);
    // × on an unseated guest asks first
    await p.evaluate(() => { const t = store.plan.tables[0]; moveGuest(t.seats.find(Boolean).id, { tableId: null }); }); await p.waitForTimeout(200);
    const row = p.locator('.group.unseated .row').first();
    if (n === 'desktop') await row.hover();
    await row.locator('.x').click({ force: true }); await p.waitForTimeout(300);
    ok(await p.locator('#dialog').isVisible() && await total() === t0, `${n}: × on an unseated guest asks first`);
    await p.keyboard.press('Escape'); await p.waitForTimeout(200);
    ok(await total() === t0, `${n}: Escape on the warning keeps them`);
    // seated guest × still just unseats
    const seatedRow = p.locator('.group[data-table] .row').first();
    if (n === 'desktop') await seatedRow.hover();
    await seatedRow.locator('.x').click({ force: true }); await p.waitForTimeout(300);
    ok(!(await p.locator('#dialog').isVisible()) && await total() === t0, `${n}: × on a seated guest just unseats`);
    ok(!errs.length, `${n}: no errors ${errs.join(' | ')}`);
    await c.close();
  }
  await b.close();
})();
