// Names on the plan fit without being cut off or overlapping, and a guest
// can be dragged from one table to another (finger and mouse).
const { chromium, ok, SCREENS, open, drag, centre } = require('./common');
(async () => {
  const browser = await chromium.launch();
  for (const [name, options] of SCREENS) {
    const { context, page, errors } = await open(browser, options);
    const r = await page.evaluate(() => {
      const labels = [...document.querySelectorAll('.label')];
      const cut = labels.filter(l => { const t = l.querySelector('.gtext'); return t.scrollWidth > t.clientWidth + 1 || t.scrollHeight > t.clientHeight + 1; }).map(l => l.title);
      const boxes = labels.map(l => ({ n: l.title, r: l.getBoundingClientRect() }));
      const overlaps = [];
      for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i].r, c = boxes[j].r;
        if (a.left < c.right - 1 && c.left < a.right - 1 && a.top < c.bottom - 1 && c.top < a.bottom - 1) overlaps.push(boxes[i].n + ' / ' + boxes[j].n);
      }
      return { count: labels.length, cut, overlaps };
    });
    ok(r.count > 20 && !r.cut.length, `${name}: no names cut off (${r.cut.join(', ')})`);
    ok(!r.overlaps.length, `${name}: no names overlap (${r.overlaps.join(', ')})`);
    const from = centre(await page.locator('.label', { hasText: 'Lucy Hall' }).boundingBox());
    const to = centre(await page.locator('.table-wrap', { hasText: 'Work' }).locator('.surface').boundingBox());
    await drag(page, context, name === 'mobile', from, to);
    ok(await page.evaluate(() => store.plan.tables.find(t => t.name === 'Work').seats.some(g => g && g.name === 'Lucy Hall')), `${name}: Lucy dragged onto the Work table`);
    ok(!errors.length, `${name}: no console errors ${errors.join(' | ')}`);
    await context.close();
  }
  await browser.close();
})();
