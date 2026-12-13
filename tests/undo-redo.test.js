// Undo and redo: the buttons and Ctrl+Z / Ctrl+Y step back and forward
// through changes, what they restore is saved, and typing in a box keeps
// the browser's own undo rather than undoing the plan.
const { chromium, ok, SCREENS, open } = require('./common');

(async () => {
  const browser = await chromium.launch();
  for (const [screen, options] of SCREENS) {
    const isPhone = screen === 'mobile';
    const { context, page, errors } = await open(browser, options);
    const tables = () => page.evaluate(() => store.plan.tables.length);
    const seatedAt = (name, table) => page.evaluate(([n, t]) => store.plan.tables.find(x => x.name === t).seats.some(g => g && g.name === n), [name, table]);
    const buttons = () => page.evaluate(() => [document.getElementById('undo').disabled, document.getElementById('redo').disabled]);

    const [undoOff, redoOff] = await buttons();
    ok(undoOff && redoOff, `${screen}: nothing to undo or redo when the plan opens`);

    // Three changes: add a table, move a guest, rename a guest
    const n0 = await tables();
    await page.click('#addTable');
    await page.waitForTimeout(300);
    await page.evaluate(() => {
      const g = allGuests(store.plan).find(x => x.name === 'Lucy Hall');
      moveGuest(g.id, { tableId: store.plan.tables.find(t => t.name === 'Work').id });
      renameGuest(allGuests(store.plan).find(x => x.name === 'Mia Rossi').id, 'Mia Rossi-Ward');
    });
    await page.waitForTimeout(200);
    ok(await tables() === n0 + 1 && await seatedAt('Lucy Hall', 'Work'), `${screen}: three changes made`);

    await page.click('#undo');
    ok(await page.evaluate(() => allGuests(store.plan).some(g => g.name === 'Mia Rossi')), `${screen}: Undo brings back the old name`);
    await page.click('#undo');
    ok(await seatedAt('Lucy Hall', 'Neighbours') && !(await seatedAt('Lucy Hall', 'Work')), `${screen}: Undo again puts the guest back at their old table`);
    await page.click('#undo');
    ok(await tables() === n0, `${screen}: Undo a third time removes the added table`);
    ok((await buttons())[0], `${screen}: Undo greys out with nothing left to undo`);

    await page.click('#redo');
    await page.click('#redo');
    ok(await tables() === n0 + 1 && await seatedAt('Lucy Hall', 'Work'), `${screen}: Redo replays the changes in order`);

    // What undo restores is saved, and history starts afresh after a reload
    await page.click('#undo');
    await page.reload();
    await page.waitForSelector('body.ready');
    await page.waitForTimeout(300);
    ok(await seatedAt('Lucy Hall', 'Neighbours') && await tables() === n0 + 1, `${screen}: the plan after undoing is what's saved`);
    ok((await buttons()).every(Boolean), `${screen}: after a reload there's nothing to undo or redo`);

    // A new change clears redo
    await page.click('#addTable');
    await page.click('#undo');
    await page.evaluate(() => renameEvent('Changed'));
    ok((await buttons())[1], `${screen}: a new change after undoing clears Redo`);

    if (!isPhone) {
      // Keyboard shortcuts
      await page.mouse.click(5, 300); // focus the page, away from any box
      const before = await tables();
      await page.click('#addTable');
      await page.keyboard.press('Escape');
      await page.keyboard.press('Control+z');
      ok(await tables() === before, `${screen}: Ctrl+Z undoes`);
      await page.keyboard.press('Control+y');
      ok(await tables() === before + 1, `${screen}: Ctrl+Y redoes`);
      await page.keyboard.press('Control+Shift+z');
      ok(await tables() === before + 1, `${screen}: Ctrl+Shift+Z with nothing to redo changes nothing`);

      // Ctrl+Z while typing in a box is the box's own undo
      await page.locator('.table-wrap', { hasText: 'Work' }).locator('.add-pill').click();
      await page.keyboard.type('Typing');
      await page.keyboard.press('Control+z');
      ok(await tables() === before + 1, `${screen}: Ctrl+Z while typing doesn't undo the plan`);
      await page.keyboard.press('Escape');
    }

    ok(errors.length === 0, `${screen}: no console errors`); if (errors.length) console.log(errors);
    await context.close();
  }
  await browser.close();
})();
