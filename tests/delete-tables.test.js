// Deleting tables from the guest list: the bin on each table works like the
// one on the plan, and Select mode has tick boxes on tables too, so guests,
// tables or both can go.
const { chromium, ok, SCREENS, open } = require('./common');

(async () => {
  const browser = await chromium.launch();
  for (const [screen, options] of SCREENS) {
    const isPhone = screen === 'mobile';
    const { context, page, errors } = await open(browser, options);
    const wait = () => page.waitForTimeout(250);
    const tap = async loc => { await (isPhone ? loc.tap() : loc.click()); await wait(); };
    const state = () => page.evaluate(() => ({ tables: store.plan.tables.map(t => t.name), guests: allGuests(store.plan).length, unseated: store.plan.unseated.length }));
    const undo = async () => { await page.evaluate(() => store.undo()); await wait(); };
    const group = name => page.locator('.group[data-table]', { has: page.locator('.tname', { hasText: name }) });
    const tool = text => page.locator('.list-tools button', { hasText: text });
    const dialog = page.locator('#dialog');
    const dialogButton = text => dialog.locator('button', { hasText: text });
    const bar = page.locator('.select-bar');
    const ticked = () => page.evaluate(() => [document.querySelectorAll('.row.picked').length, document.querySelectorAll('.group-head.picked').length]);
    const shot = name => page.screenshot({ path: `${__dirname}/output/delete-tables-${name}-${screen}.png` });
    if (isPhone) await tap(page.locator('#listTab'));
    const start = await state();
    const nTables = start.tables.length;

    // ----- The bin -----
    await group('Top Table').scrollIntoViewIfNeeded();
    if (!isPhone) await group('Top Table').hover();
    await shot('bin');
    await tap(group('Top Table').locator('.remove-table'));
    ok((await dialog.innerText()).includes('Remove this table?') && (await dialog.innerText()).includes('6 guests'), `${screen}: the bin asks first, like the one on the plan`);
    await tap(dialogButton('Cancel'));
    ok((await state()).tables.length === nTables, `${screen}: Cancel keeps the table`);
    await tap(group('Top Table').locator('.remove-table'));
    await tap(dialogButton('Remove table'));
    let now = await state();
    ok(!now.tables.includes('Top Table') && now.unseated === start.unseated + 6 && now.guests === start.guests, `${screen}: the table goes and its guests move to the unseated list`);
    await undo();
    ok((await state()).tables.includes('Top Table'), `${screen}: undo brings it back`);
    await page.evaluate(() => { addTable(null); }); await wait();
    const added = (await state()).tables.at(-1);
    await tap(group(added).locator('.remove-table'));
    ok(!(await page.evaluate(() => isDialogOpen())) && (await state()).tables.length === nTables, `${screen}: an empty table goes straight away`);

    // Unseating everyone is still there, as its own button
    await tap(group('Work').locator('.clear-table'));
    now = await state();
    ok(now.tables.includes('Work') && now.unseated === start.unseated + 6, `${screen}: Unseat all keeps the table (${now.unseated - start.unseated} moved)`);
    ok(await group('Work').locator('.clear-table').isHidden(), `${screen}: ...and goes away once the table's empty`);
    await undo();

    // ----- Tick boxes -----
    await tap(tool('Select'));
    ok(await page.locator('.group-head.pickable').count() === nTables, `${screen}: Select mode puts a tick box on every table`);
    ok(await page.locator('.remove-table, .clear-table').count() === 0, `${screen}: the bins step aside`);
    await tap(group('Work').locator('.tname'));
    ok((await ticked()).join() === '0,1' && (await bar.innerText()).includes('Delete 1 table'), `${screen}: ticking a table doesn't tick its guests, or start renaming it`);
    ok(await page.evaluate(() => !document.querySelector('[contenteditable="true"]') && !ui.selectedTableId), `${screen}: ...or select it on the plan`);
    await tap(bar.locator('.danger'));
    ok(/Delete Work\?/.test(await dialog.innerText()) && /6 guests sat there move/.test(await dialog.innerText()), `${screen}: the warning says where its guests go`);
    await tap(dialogButton('Delete table'));
    now = await state();
    ok(!now.tables.includes('Work') && now.guests === start.guests && now.unseated === start.unseated + 6, `${screen}: only the table is deleted`);
    await undo();

    // Select all ticks everything
    await tap(tool('Select'));
    await tap(tool('Select all'));
    ok((await ticked()).join() === `${start.guests},${nTables}`, `${screen}: Select all ticks every guest and every table`);
    const fits = await page.evaluate(() => [...document.querySelectorAll('.list-tools > *, .select-bar > *')].every(n => {
      const r = n.getBoundingClientRect();
      return r.left >= 0 && r.right <= innerWidth && n.scrollWidth <= n.clientWidth + 1;
    }));
    ok(fits && (await page.locator('.list-tools').boundingBox()).height < 50, `${screen}: the buttons fit on the screen, in one row`);
    await shot('select-all');

    // ...then keep the tables
    await tap(tool('All tables'));
    ok((await ticked()).join() === `${start.guests},0`, `${screen}: unticking All tables keeps the tables`);
    await tap(bar.locator('.danger'));
    ok(/Delete the whole guest list\?/.test(await dialog.innerText()) && /Your tables stay/.test(await dialog.innerText()), `${screen}: the warning says the tables stay`);
    await tap(dialogButton('Cancel'));

    // ...or keep the guests
    await tap(tool('All tables')); await tap(tool('All guests'));
    ok((await ticked()).join() === `0,${nTables}`, `${screen}: or all the tables without the guests`);
    await tap(bar.locator('.danger'));
    ok(/Delete all your tables\?/.test(await dialog.innerText()) && /one new, empty table/.test(await dialog.innerText()), `${screen}: the warning says a new, empty table is left`);
    await tap(dialogButton('Delete 5 tables'));
    now = await state();
    ok(now.tables.join() === 'Table 1' && now.guests === start.guests && now.unseated === start.guests, `${screen}: all tables deleted, every guest kept and unseated`);
    ok(await group('Table 1').locator('.remove-table').isDisabled(), `${screen}: the only table left can't be binned`);
    if (isPhone) await tap(page.locator('#planTab'));
    const inView = await page.evaluate(() => { const r = document.querySelector('.surface').getBoundingClientRect(), f = document.getElementById('floor').getBoundingClientRect(); return r.left >= f.left && r.right <= f.right && r.top >= f.top && r.bottom <= f.bottom; });
    ok(inView, `${screen}: the new table is in view on the plan`);
    if (isPhone) await tap(page.locator('#listTab'));
    await undo();

    // Everything
    await tap(tool('Select')); await tap(tool('Select all')); await tap(bar.locator('.danger'));
    await shot('warning');
    await tap(dialogButton('Delete everything'));
    now = await state();
    ok(now.tables.join() === 'Table 1' && now.guests === 0, `${screen}: Delete everything leaves one empty table`);
    ok(await tool('Select').count() === 0, `${screen}: nothing left to select`);
    await page.waitForTimeout(400);
    await page.reload(); await page.waitForSelector('body.ready');
    ok((await state()).tables.join() === 'Table 1', `${screen}: the plan still opens after a reload`);

    ok(errors.length === 0, `${screen}: no console errors${errors.length ? ': ' + errors.join('; ') : ''}`);
    await context.close();
  }
  await browser.close();
})();
