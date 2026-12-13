// The Add guest box: type a new name to add someone, or search the plan to
// move someone here. Enter, arrows, Escape, and tapping away all behave.
const { chromium, ok, SCREENS, open } = require('./common');

(async () => {
  const browser = await chromium.launch();
  for (const [screen, options] of SCREENS) {
    const isPhone = screen === 'mobile';
    const { context, page, errors } = await open(browser, options);
    const work = page.locator('.table-wrap', { hasText: 'Work' });
    const openBox = async () => {
      if (isPhone) await work.locator('.add-pill').tap(); else await work.locator('.add-pill').click();
      await page.waitForTimeout(200);
    };
    const atWork = name => page.evaluate(n => store.plan.tables.find(t => t.name === 'Work').seats.some(g => g && g.name === n), name);
    const exists = name => page.evaluate(n => allGuests(store.plan).some(g => g.name === n), name);
    const guests = () => page.evaluate(() => allGuests(store.plan).length);

    await openBox();
    ok(await page.locator('#picker').isVisible(), `${screen}: "Add guest" on a table opens the box`);
    ok((await page.locator('#picker .card-title').textContent()) === 'Add to Work', `${screen}: it says which table`);
    ok(await page.evaluate(() => document.activeElement === document.querySelector('#picker input')), `${screen}: the search box is ready to type in`);
    if (isPhone) {
      const box = await page.locator('#picker').boundingBox();
      const view = page.viewportSize();
      ok(box.x >= 0 && box.x + box.width <= view.width && box.y + box.height <= view.height, `${screen}: the box fits on screen`);
    }

    // Search for someone at another table and move them here
    await page.keyboard.type('hann');
    await page.waitForTimeout(100);
    ok(await page.locator('#picker .picker-option.active mark').textContent() === 'Hann', `${screen}: typing finds "Hannah Wu", with the match in bold`);
    ok((await page.locator('#picker .picker-option.active .picker-where').textContent()) === 'Uni Friends', `${screen}: it shows where they're sat now`);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(200);
    ok(await atWork('Hannah Wu') && !(await page.locator('#picker').isVisible()), `${screen}: Enter moves them to this table and closes the box`);

    // Someone at this table already isn't offered
    await openBox();
    await page.keyboard.type('Rachel');
    await page.waitForTimeout(100);
    ok(await page.locator('#picker .picker-option:not(.new)').count() === 0, `${screen}: people already at this table aren't offered`);
    await page.keyboard.press('Escape');

    // A new name with Enter
    const n0 = await guests();
    await openBox();
    await page.keyboard.type('Zed Newman');
    ok((await page.locator('#picker .picker-option.active').textContent()).includes('Add "Zed Newman" as a new guest'), `${screen}: a new name offers to add them`);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(200);
    ok(await atWork('Zed Newman') && await guests() === n0 + 1, `${screen}: Enter adds the new guest to this table`);

    // Escape cancels a typed name
    await openBox();
    await page.keyboard.type('Not Wanted');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    ok(!(await exists('Not Wanted')) && !(await page.locator('#picker').isVisible()), `${screen}: Escape closes without adding`);

    // Tapping away keeps a typed name, with Undo
    await openBox();
    await page.keyboard.type('Kept Name');
    const floor = await page.locator('#floor').boundingBox();
    if (isPhone) await page.mouse.click(floor.x + 10, floor.y + 80); else await page.mouse.click(floor.x + 10, floor.y + floor.height - 20);
    await page.waitForTimeout(300);
    ok(await atWork('Kept Name'), `${screen}: tapping away keeps the typed name`);
    ok((await page.locator('#toast').textContent()).includes('Added Kept Name'), `${screen}: ...and says so, with Undo`);
    await page.locator('#toast button').click();
    await page.waitForTimeout(200);
    ok(!(await exists('Kept Name')), `${screen}: Undo takes it back off`);

    // Arrow keys move through the matches
    await openBox();
    await page.keyboard.type('Clarke');
    await page.waitForTimeout(100);
    const first = await page.locator('#picker .picker-option.active .picker-name').textContent();
    await page.keyboard.press('ArrowDown');
    const second = await page.locator('#picker .picker-option.active .picker-name').textContent();
    ok(first !== second && second.includes('Clarke'), `${screen}: the down arrow moves to the next match`);
    await page.keyboard.press('Escape');

    // Typing an existing name exactly, then tapping away, doesn't add a twin
    const n1 = await guests();
    await openBox();
    await page.keyboard.type('Uncle Frank');
    await page.mouse.click(floor.x + 10, floor.y + (isPhone ? 80 : floor.height - 20));
    await page.waitForTimeout(300);
    ok(await guests() === n1, `${screen}: typing someone's exact name and tapping away doesn't add a duplicate`);

    ok(errors.length === 0, `${screen}: no console errors`); if (errors.length) console.log(errors);
    await context.close();
  }
  await browser.close();
})();
