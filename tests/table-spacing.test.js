// How close tables can go: one above another, their names nearly touch but
// never overlap, and the options bar (which only shows for the table in use)
// doesn't keep them apart. Dropping one on top of another still moves it clear.
const { chromium, ok, SCREENS, open, drag, centre } = require('./common');

(async () => {
  const browser = await chromium.launch();
  for (const [screen, options] of SCREENS) {
    const isPhone = screen === 'mobile';
    const { context, page, errors } = await open(browser, options);

    // Two full rectangular tables, far apart, one above the other
    const setUp = shape => page.evaluate(shape => {
      store.commit(p => {
        p.tables.length = 2;
        p.tables.forEach((t, i) => {
          t.shape = shape;
          delete t.ends;
          t.seats = Array.from({ length: 8 }, (_, n) => newGuest(`Firstname${n} Surname${i}`));
          Object.assign(t, { x: 440, y: 440 + i * 660 });
        });
      });
      selectTable(null);
      viewport.fit();
    }, shape);
    const table = i => page.locator('.table-wrap').nth(i);
    // Drags the lower table so its centre lands `gap` room pixels below the upper one's
    const dragTo = async gap => {
      const zoom = await page.evaluate(() => viewport.zoom);
      const upper = await page.evaluate(() => store.plan.tables[0]);
      const lower = await page.evaluate(() => store.plan.tables[1]);
      const box = await table(1).locator('.surface').boundingBox();
      const from = [box.x + box.width * 0.5, box.y + box.height * 0.12]; // clear of "Add guest"
      await drag(page, context, isPhone, from, [from[0] + (upper.x - lower.x) * zoom, from[1] + (upper.y + gap - lower.y) * zoom]);
      return page.evaluate(() => { const [a, b] = store.plan.tables; return { dx: b.x - a.x, dy: b.y - a.y }; });
    };
    // Do any names, seats or table tops of the two tables overlap on screen?
    const overlaps = () => page.evaluate(() => {
      const parts = [...document.querySelectorAll('.table-wrap')].map(w => [...w.querySelectorAll('.surface, .seat, .label')].map(n => n.getBoundingClientRect()));
      return parts[0].some(a => parts[1].some(b => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom));
    });

    for (const shape of ['rect', 'square', 'round', 'oval']) {
      await setUp(shape);
      await page.waitForTimeout(200);
      // The names' outer edges, from each table's centre: the closest they could ever go
      const touching = await page.evaluate(() => { const g = geometry(store.plan.tables[0]); return g.height - 2 * PAD - MENU_H; });
      const close = Math.ceil((touching + 8) / 22) * 22;
      const at = await dragTo(close);
      ok(at.dx === 0 && at.dy === close, `${screen}: ${shape} tables can go one above the other with names nearly touching (${at.dy}px between centres)`);
      ok(!await overlaps(), `${screen}: ...and nothing overlaps`);
      if (shape === 'rect') await page.screenshot({ path: `${__dirname}/output/table-spacing-${screen}.png` });
    }

    // On top of the other table: moved clear
    await setUp('rect');
    await page.waitForTimeout(200);
    const at = await dragTo(66);
    ok((at.dx !== 0 || at.dy !== 0) && !await overlaps(), `${screen}: dropped on another table, it settles clear of it`);

    // The upper table's options still open, on top of the table below, and work
    if (!isPhone) {
      await setUp('rect');
      await page.evaluate(() => { store.commit(p => { p.tables[1].y = p.tables[0].y + 286; }); viewport.fit(); });
      await page.waitForTimeout(200);
      const top = await table(0).locator('.surface').boundingBox();
      await page.mouse.click(top.x + top.width * 0.2, top.y + top.height / 2);
      await page.waitForTimeout(200);
      const [x, y] = centre(await table(0).locator('.table-menu').boundingBox());
      ok(await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('.table-menu'), [x, y]), `${screen}: the upper table's options show on top of the table below`);
      await table(0).locator('.table-menu .menu-btn', { has: page.locator('svg') }).nth(2).click();
      ok(await page.evaluate(() => store.plan.tables[0].shape !== 'rect' && store.plan.tables[1].shape === 'rect'), `${screen}: ...and work`);
    }

    ok(errors.length === 0, `${screen}: no console errors${errors.length ? ': ' + errors.join('; ') : ''}`);
    await context.close();
  }
  await browser.close();
})();
