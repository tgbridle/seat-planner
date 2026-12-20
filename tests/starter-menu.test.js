// The starter menu (Start my plan / Explore a sample / Add my guest list)
// appears every time a new, empty event starts: a first visit, "+", "New
// event" in the events menu, and deleting the last event. Pressing outside
// it or Escape closes it and leaves the empty event to fill in by hand.
const { chromium, ok, SCREENS, open } = require('./common');

(async () => {
  const browser = await chromium.launch();
  for (const [screen, options] of SCREENS) {
    // A first visit, with nothing saved
    const { context, page, errors } = await open(browser, options, '');
    const dialogText = () => page.evaluate(() => isDialogOpen() ? document.getElementById('dialog').textContent : '');
    const starterOpen = async () => (await dialogText()).includes('Start my plan');
    const names = () => page.evaluate(() => store.events.map(e => e.name));
    const current = () => page.evaluate(() => store.plan.eventName);
    const pick = async title => { await page.locator('#dialog .welcome-choice', { hasText: title }).click(); await page.waitForTimeout(300); };
    const pressOutside = async () => { await page.mouse.click(4, 4); await page.waitForTimeout(250); };
    const plusButton = async () => { await page.click('#newEvent'); await page.waitForTimeout(250); };
    const menuNewEvent = async () => {
      await page.click('#eventSwitch'); await page.waitForTimeout(200);
      await page.locator('#eventMenu .menu-item', { hasText: 'New event' }).click(); await page.waitForTimeout(250);
    };

    ok(await starterOpen() && (await dialogText()).includes('Welcome to Seat Planner'), `${screen}: first visit shows the welcome starter menu`);

    // Sample from the starter menu takes the place of the empty event
    await pick('Explore a sample wedding');
    ok(await current() === "Emma & James's Wedding (sample)", `${screen}: first visit, sample opens`);
    ok((await names()).length === 1, `${screen}: no empty event left behind next to the sample (${await names()})`);

    // "+" button
    await plusButton();
    ok(await starterOpen() && (await dialogText()).includes('Start your new event'), `${screen}: "+" shows the starter menu`);
    ok(await current() === 'Untitled event' && (await names()).length === 2, `${screen}: "+" has already made the new event`);
    await pressOutside();
    ok(!(await starterOpen()) && await current() === 'Untitled event', `${screen}: pressing outside closes it and keeps the empty event`);
    ok(await page.evaluate(() => document.activeElement !== document.getElementById('eventName') || !document.getElementById('eventName').isContentEditable), `${screen}: closing it doesn't start renaming (no keyboard)`);

    // "New event" in the events menu, closed with Escape
    await menuNewEvent();
    ok(await starterOpen(), `${screen}: "New event" in the events menu shows the starter menu`);
    await page.keyboard.press('Escape'); await page.waitForTimeout(200);
    ok(!(await starterOpen()) && (await names()).length === 3, `${screen}: Escape closes it and keeps the new event`);

    // Start my plan: straight into naming
    await plusButton();
    await pick('Start my plan');
    ok(await page.evaluate(() => document.getElementById('eventName').isContentEditable && document.activeElement === document.getElementById('eventName')), `${screen}: Start my plan goes into naming the event`);
    await page.keyboard.press('Control+a'); await page.keyboard.type('Garden Party'); await page.keyboard.press('Enter'); await page.waitForTimeout(200);
    ok(await current() === 'Garden Party', `${screen}: and the name is kept`);

    // Add my guest list: the import box, for the new event
    await menuNewEvent();
    await pick('Add my guest list');
    ok(await page.evaluate(() => isDialogOpen() && !!document.querySelector('#dialog .paste-box')), `${screen}: Add my guest list opens the import box`);
    await page.keyboard.press('Escape'); await page.waitForTimeout(200);

    // Sample from a "+" menu: replaces the empty event just made
    const before = (await names()).length;
    await plusButton();
    await pick('Explore a sample wedding');
    ok((await names()).length === before + 1 && !(await names()).slice(0, 1).includes('Untitled event') && await current() === "Emma & James's Wedding (sample)", `${screen}: sample from the starter menu replaces the empty new event`);

    // A changed new event is never removed by choosing the sample
    await plusButton();
    await pressOutside();
    await page.evaluate(() => addTable(null, { x: 0, y: 0 }));
    const n = (await names()).length;
    await page.evaluate(() => showWelcome());
    await pick('Explore a sample wedding');
    ok((await names()).length === n + 1, `${screen}: a new event with changes in it is kept when the sample opens`);

    // Deleting every event: the fresh one that takes the last one's place gets the menu too
    for (let left = (await names()).length; left > 0; left--) {
      await page.click('#eventSwitch'); await page.waitForTimeout(200);
      await page.locator('#eventMenu .event-row').first().locator('button[title="Delete"]').click(); await page.waitForTimeout(200);
      await page.locator('#dialog button', { hasText: 'Delete event' }).click(); await page.waitForTimeout(300);
      if (left > 1) ok(!(await starterOpen()), `${screen}: deleting with others left opens another event, no starter menu (${left - 1} left)`);
    }
    ok(await starterOpen() && (await names()).length === 1 && await current() === 'Untitled event', `${screen}: deleting the last event shows the starter menu for the new one`);
    await page.screenshot({ path: `${__dirname}/output/starter-menu-${screen}.png` });
    await pressOutside();

    // A return visit doesn't show it (nothing new was started)
    await page.reload(); await page.waitForSelector('body.ready'); await page.waitForTimeout(300);
    ok(!(await page.evaluate(() => isDialogOpen())), `${screen}: no starter menu on a return visit`);

    ok(errors.length === 0, `${screen}: no console errors${errors.length ? ': ' + errors.join('; ') : ''}`);
    await context.close();
  }
  await browser.close();
})();
