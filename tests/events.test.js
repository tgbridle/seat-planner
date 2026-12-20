// Several events: make a new one, switch between them, duplicate and
// delete them, and reopen the last one used.
const { chromium, ok, SCREENS, open } = require('./common');

const SAMPLE = "Emma & James's Wedding (sample)";

(async () => {
  const browser = await chromium.launch();
  for (const [screen, options] of SCREENS) {
    const { context, page, errors } = await open(browser, options);
    const names = () => page.evaluate(() => store.events.map(e => e.name));
    const current = () => page.evaluate(() => store.plan.eventName);
    const menuRow = name => page.locator('#eventMenu .event-row', { has: page.locator('.event-title', { hasText: name }) });
    const openMenu = async () => { await page.click('#eventSwitch'); await page.waitForTimeout(200); };

    const start = (await names()).length;
    ok(await current() === SAMPLE, `${screen}: the sample wedding is open`);

    // "+" next to the event name: a new event, the starter menu, then naming it
    await page.click('#newEvent');
    await page.waitForTimeout(200);
    await page.locator('#dialog .welcome-choice', { hasText: 'Start my plan' }).click();
    await page.waitForTimeout(200);
    await page.keyboard.press('Control+a');
    await page.keyboard.type('Office Party');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(200);
    ok(await current() === 'Office Party' && (await names()).length === start + 1, `${screen}: "+" makes a new event, and Start my plan names it`);
    ok(await page.evaluate(() => store.plan.tables.length === 1 && allGuests(store.plan).length === 0), `${screen}: a new event starts with one empty table`);
    await page.evaluate(() => addGuest(store.plan.tables[0].id, 0, 'Olive Office'));

    // Switch back to the sample from the menu
    await openMenu();
    ok(await page.locator('#eventMenu').isVisible(), `${screen}: the events menu opens`);
    ok(await menuRow('Office Party').evaluate(n => n.classList.contains('current')), `${screen}: the open event is marked in the menu`);
    await menuRow(SAMPLE).locator('.event-open').click();
    await page.waitForTimeout(300);
    ok(await current() === SAMPLE && await page.evaluate(() => allGuests(store.plan).length === 36), `${screen}: switching back shows the sample, unchanged`);
    ok(await page.evaluate(() => !document.getElementById('list').textContent.includes('Olive Office')), `${screen}: the other event's guests don't show`);
    ok(await page.evaluate(() => document.getElementById('undo').disabled), `${screen}: undo doesn't carry over between events`);

    // Duplicate
    await openMenu();
    await menuRow(SAMPLE).locator('button[title="Duplicate"]').click();
    await page.waitForTimeout(300);
    ok(await current() === 'Copy of ' + SAMPLE && await page.evaluate(() => allGuests(store.plan).length === 36), `${screen}: Duplicate makes and opens a full copy`);

    // Delete asks first; Cancel keeps it
    await openMenu();
    await menuRow('Copy of').locator('button[title="Delete"]').click();
    await page.waitForTimeout(200);
    ok(await page.locator('#dialog').isVisible() && (await page.locator('#dialog').textContent()).includes('Delete this event?'), `${screen}: Delete asks first`);
    await page.locator('#dialog button', { hasText: 'Cancel' }).click();
    await page.waitForTimeout(200);
    ok((await names()).includes('Copy of ' + SAMPLE), `${screen}: Cancel keeps the event`);
    await openMenu();
    await menuRow('Copy of').locator('button[title="Delete"]').click();
    await page.locator('#dialog button', { hasText: 'Delete event' }).click();
    await page.waitForTimeout(300);
    ok(!(await names()).includes('Copy of ' + SAMPLE) && (await names()).length === start + 1, `${screen}: Delete event removes it`);
    ok(await page.evaluate(() => !!store.plan && !store.readOnly), `${screen}: another event opens in its place`);

    // The last event used opens next time
    await openMenu();
    await menuRow('Office Party').locator('.event-open').click();
    await page.waitForTimeout(200);
    await page.reload();
    await page.waitForSelector('body.ready');
    await page.waitForTimeout(300);
    ok(await current() === 'Office Party' && await page.evaluate(() => allGuests(store.plan).some(g => g.name === 'Olive Office')), `${screen}: reopening the app opens the last event used`);
    ok(!(await page.evaluate(() => isDialogOpen())), `${screen}: no welcome screen on a return visit`);

    ok(errors.length === 0, `${screen}: no console errors`); if (errors.length) console.log(errors);
    await context.close();
  }
  await browser.close();
})();
