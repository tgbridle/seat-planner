// Zooming and panning the floor: the zoom buttons, Ctrl + wheel (a trackpad
// pinch), two-finger pinch on a phone, and the limits that stop you losing
// the plan off screen.
const { chromium, ok, SCREENS, open } = require('./common');

(async () => {
  const browser = await chromium.launch();
  for (const [screen, options] of SCREENS) {
    const isPhone = screen === 'mobile';
    const { context, page, errors } = await open(browser, options);
    const zoom = () => page.evaluate(() => viewport.zoom);
    const label = () => page.locator('#zoomReset').textContent();
    const press = async id => { if (isPhone) await page.locator(id).tap(); else await page.click(id); await page.waitForTimeout(100); };
    // How many tables are at least partly on the visible floor
    const onScreen = () => page.evaluate(() => {
      const f = document.getElementById('floor').getBoundingClientRect();
      return [...document.querySelectorAll('#room .table-wrap .surface')].filter(n => {
        const r = n.getBoundingClientRect();
        return r.right > f.left && r.left < f.right && r.bottom > f.top && r.top < f.bottom;
      }).length;
    });
    const allTables = await page.evaluate(() => store.plan.tables.length);

    ok(await onScreen() === allTables, `${screen}: the whole plan fits on screen when it opens`);

    await press('#zoomReset');
    ok(await zoom() === 1 && await label() === '100%', `${screen}: the percentage button goes to 100%`);
    await press('#zoomIn');
    ok(Math.abs(await zoom() - 1.25) < 0.001 && await label() === '125%', `${screen}: + zooms in a step`);
    await press('#zoomOut');
    ok(Math.abs(await zoom() - 1) < 0.001, `${screen}: − zooms back out`);
    for (let i = 0; i < 10; i++) await press('#zoomIn');
    ok(await zoom() === 2, `${screen}: zooming in stops at 200%`);
    for (let i = 0; i < 20; i++) await press('#zoomOut');
    const lowest = await zoom();
    ok(lowest >= 0.2 && lowest <= 0.5, `${screen}: zooming out stops (at ${Math.round(lowest * 100)}%)`);
    ok(await onScreen() === allTables, `${screen}: zoomed right out, every table is on screen`);
    await press('#zoomIn');
    await press('#zoomFit');
    ok(await onScreen() === allTables, `${screen}: Fit shows every table`);

    const floor = await page.locator('#floor').boundingBox();
    const mid = [floor.x + floor.width / 2, floor.y + floor.height / 2];
    if (!isPhone) {
      // Ctrl + wheel (and a trackpad pinch) zooms around the pointer
      const z0 = await zoom();
      await page.mouse.move(...mid);
      await page.keyboard.down('Control');
      await page.mouse.wheel(0, -100);
      await page.keyboard.up('Control');
      await page.waitForTimeout(100);
      ok(await zoom() > z0, `${screen}: Ctrl + wheel zooms in`);
      // Plain wheel pans, and can't pan the plan away
      for (let i = 0; i < 40; i++) await page.mouse.wheel(0, 1000);
      await page.waitForTimeout(100);
      ok(await onScreen() > 0, `${screen}: scrolling a long way still leaves the plan in view`);
      // Dragging empty floor pans
      await page.click('#zoomFit');
      const t0 = await page.locator('#room').evaluate(n => n.style.transform);
      const empty = [floor.x + 20, floor.y + floor.height - 30];
      await page.mouse.move(...empty);
      await page.mouse.down();
      await page.mouse.move(empty[0] + 60, empty[1] - 40, { steps: 8 });
      await page.mouse.up();
      ok(await page.locator('#room').evaluate(n => n.style.transform) !== t0, `${screen}: dragging empty floor pans`);
    } else {
      // Two-finger pinch
      await page.locator('#zoomReset').tap();
      const z0 = await zoom();
      const cdp = await context.newCDPSession(page);
      const fingers = (type, d) => cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' ? [] : [{ x: mid[0] - d, y: mid[1], id: 1 }, { x: mid[0] + d, y: mid[1], id: 2 }],
      });
      await fingers('touchStart', 40);
      for (let d = 50; d <= 120; d += 10) { await fingers('touchMove', d); await page.waitForTimeout(16); }
      await fingers('touchEnd');
      await page.waitForTimeout(200);
      ok(await zoom() > z0 * 1.5, `${screen}: spreading two fingers zooms in`);
      await fingers('touchStart', 120);
      for (let d = 110; d >= 20; d -= 10) { await fingers('touchMove', d); await page.waitForTimeout(16); }
      await fingers('touchEnd');
      await page.waitForTimeout(200);
      ok(await zoom() < z0, `${screen}: pinching two fingers zooms out`);
      ok(await onScreen() > 0, `${screen}: after pinching, the plan is still in view`);
    }

    ok(errors.length === 0, `${screen}: no console errors`); if (errors.length) console.log(errors);
    await context.close();
  }
  await browser.close();
})();
