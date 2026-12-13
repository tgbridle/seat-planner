const BASE = process.env.BASE_URL || 'http://localhost:8080';
const OUT = require('path').join(__dirname, 'output') + '/';
const { chromium, devices } = require('playwright');
const ok = (c, m) => console.log((c ? 'PASS ' : 'FAIL ') + m);
(async () => {
  const b = await chromium.launch();
  for (const mode of ['phone', 'desk']) {
    const ctx = await b.newContext(mode === 'phone' ? { ...devices['Pixel 7'], colorScheme: 'dark' } : { viewport: { width: 1400, height: 900 } });
    const pg = await ctx.newPage();
    const errs = []; pg.on('pageerror', e => errs.push(e.message)); pg.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
    await pg.goto(BASE + '/app.html#sample');
    await pg.waitForSelector('body.ready'); await pg.waitForTimeout(400);
    const state = () => pg.evaluate(() => ({ tables: store.plan.tables.length, unseated: store.plan.unseated.length, top: !!store.plan.tables.find(t => t.name === 'Top Table') }));
    const openDel = async name => {
      await pg.evaluate(n => focusTable(store.plan.tables.find(t => t.name === n).id), name);
      await pg.waitForTimeout(500);
      await pg.waitForTimeout(400);
      await pg.locator('.table-menu button[aria-label^="Remove table"]:visible, .table-menu button[title^="Remove table"]:visible').first().click();
      await pg.waitForTimeout(300);
    };
    const before = await state();
    await openDel('Top Table');
    const dlg = await pg.evaluate(() => ({ open: dialog.open, text: dialog.innerText }));
    ok(dlg.open, `${mode}: dialog opens for a table with guests`);
    console.log('   ', JSON.stringify(dlg.text));
    await pg.screenshot({ path: OUT + `del-${mode}.png` });
    await pg.getByRole('button', { name: 'Cancel' }).click(); await pg.waitForTimeout(200);
    ok(JSON.stringify(await state()) === JSON.stringify(before), `${mode}: Cancel keeps the table`);
    await openDel('Top Table'); await pg.keyboard.press('Escape'); await pg.waitForTimeout(200);
    ok((await state()).top, `${mode}: Escape keeps the table`);
    await openDel('Top Table');
    await pg.locator('#dialog').getByRole('button', { name: 'Remove table' }).click(); await pg.waitForTimeout(300);
    const after = await state();
    ok(!after.top && after.unseated === before.unseated + 6 && after.tables === before.tables - 1, `${mode}: Remove table moves 6 guests to unseated`);
    await pg.evaluate(() => store.undo()); await pg.waitForTimeout(200);
    ok((await state()).top, `${mode}: undo brings it back`);
    // empty table: add one, remove without dialog
    const n0 = (await state()).tables;
    await pg.evaluate(() => { const t = addTable(); });
    await pg.waitForTimeout(400);
    const newName = await pg.evaluate(() => store.plan.tables.at(-1).name);
    await openDel(newName);
    const open2 = await pg.evaluate(() => dialog.open);
    ok(!open2 && (await state()).tables === n0, `${mode}: empty table removed with no dialog`);
    ok(errs.length === 0, `${mode}: no console errors ${errs.join(' | ')}`);
    await ctx.close();
  }
  await b.close();
})();
