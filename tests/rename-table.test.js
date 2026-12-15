// Renaming a table. On phones and touch screens it happens in the docked
// table menu (pencil or name), which sits above the keyboard, so the name
// stays in view while typing. With a mouse, the name on the table is edited.
const { chromium, devices } = require('playwright');
const { open, ok } = require('./common');
const OUT = require('path').join(__dirname, 'output') + '/';

const tableName = (page, id) => page.evaluate(id => store.plan.tables.find(t => t.id === id).name, id);

(async () => {
  const browser = await chromium.launch();

  // ---------- phone ----------
  {
    const { context, page, errors } = await open(browser, { ...devices['Pixel 7'] });
    const work = page.locator('.table-wrap', { hasText: 'Work' });
    const id = await work.getAttribute('data-table');
    await work.locator('.tcount').tap(); await page.waitForTimeout(200);
    const pencil = page.locator('#tableBar .bar-edit');
    ok(await pencil.isVisible(), 'phone: the table menu has a pencil to rename the table');
    const box = await pencil.boundingBox();
    ok(box.width >= 36 && box.height >= 36, 'phone: the pencil is big enough for a finger');

    // Pencil: the name in the menu becomes editable, with the text selected
    await pencil.tap(); await page.waitForTimeout(200);
    const title = page.locator('#tableBar .bar-title');
    ok(await title.getAttribute('contenteditable') === 'true', 'phone: pencil makes the name in the menu editable');
    ok(await page.evaluate(() => document.activeElement.classList.contains('bar-title')), 'phone: ...and puts the cursor in it');
    ok(await work.locator('.tname[contenteditable="true"]').count() === 0, 'phone: ...not the name on the table');
    ok(!(await pencil.isVisible()), 'phone: the pencil hides while typing');
    await page.keyboard.type('Office');
    await page.screenshot({ path: OUT + 'rename-table-phone.png' });
    await page.keyboard.press('Enter'); await page.waitForTimeout(200);
    ok(await tableName(page, id) === 'Office', 'phone: Enter saves the new name');
    ok(await page.locator('#tableBar').isVisible(), 'phone: the table menu stays open after renaming');
    ok(await page.locator('#tableBar .bar-title').textContent() === 'Office', 'phone: the menu shows the new name');
    ok(await work.count() === 0 && await page.locator('.table-wrap .tname', { hasText: 'Office' }).count() === 1, 'phone: the table shows the new name');

    // Tap the name in the menu: Escape cancels
    await page.locator('#tableBar .bar-title').tap(); await page.waitForTimeout(200);
    ok(await page.locator('#tableBar .bar-title').getAttribute('contenteditable') === 'true', 'phone: tapping the name in the menu also renames');
    await page.keyboard.type('Nope'); await page.keyboard.press('Escape'); await page.waitForTimeout(200);
    ok(await tableName(page, id) === 'Office', 'phone: Escape keeps the old name');
    ok(await page.locator('#tableBar').isVisible(), 'phone: ...and keeps the menu open');

    // A second tap on the name on the table renames in the menu, not on the table
    const office = page.locator('.table-wrap', { hasText: 'Office' });
    await office.locator('.tname').tap(); await page.waitForTimeout(200);
    ok(await page.locator('#tableBar .bar-title').getAttribute('contenteditable') === 'true'
      && await office.locator('.tname[contenteditable="true"]').count() === 0,
      'phone: tapping the selected table\'s name renames it in the menu');
    await page.keyboard.type('Colleagues');
    // Tapping away saves, and closes the menu as before
    await page.locator('#floor').tap({ position: { x: 20, y: 300 } }); await page.waitForTimeout(200);
    ok(await tableName(page, id) === 'Colleagues', 'phone: tapping away saves the new name');

    // Undo brings the old name back
    await page.locator('#undo').tap().catch(() => page.evaluate(() => store.undo())); await page.waitForTimeout(200);
    ok(await tableName(page, id) === 'Office', 'phone: undo restores the previous name');

    // A first tap on an unselected table's name still only selects it
    await page.locator('#floor').tap({ position: { x: 20, y: 300 } }); await page.waitForTimeout(200);
    await page.locator('.table-wrap', { hasText: 'Office' }).locator('.tname').tap(); await page.waitForTimeout(200);
    ok(await page.locator('[contenteditable="true"]').count() === 0 && await page.locator('#tableBar').isVisible(),
      'phone: first tap on a name just selects the table');
    ok(errors.length === 0, 'phone: no console errors'); if (errors.length) console.log(errors);
    await context.close();
  }

  // ---------- desktop ----------
  {
    const { context, page, errors } = await open(browser, { viewport: { width: 1400, height: 900 } });
    ok(!(await page.locator('#tableBar').isVisible()), 'desktop: no docked table menu');
    const work = page.locator('.table-wrap', { hasText: 'Work' });
    const id = await work.getAttribute('data-table');
    await work.locator('.tname').click(); await page.waitForTimeout(200);
    ok(await work.locator('.tname').getAttribute('contenteditable') === 'true', 'desktop: clicking the name on the table still renames it there');
    await page.keyboard.type('Office'); await page.keyboard.press('Enter'); await page.waitForTimeout(200);
    ok(await tableName(page, id) === 'Office', 'desktop: Enter saves the new name');
    ok(errors.length === 0, 'desktop: no console errors'); if (errors.length) console.log(errors);
    await context.close();
  }
  await browser.close();
})();
