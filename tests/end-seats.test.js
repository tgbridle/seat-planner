const BASE = process.env.BASE_URL || 'http://localhost:8080';
const OUT = require('path').join(__dirname, 'output') + '/';
const { chromium, devices } = require('playwright');
const ok = (c, m) => console.log((c ? 'PASS ' : 'FAIL ') + m);
(async () => {
  const b = await chromium.launch();
  for (const n of ['desktop', 'mobile']) {
    const c = await b.newContext(n === 'mobile' ? { ...devices['Pixel 7'], colorScheme: 'dark' } : { viewport: { width: 1400, height: 900 } });
    const p = await c.newPage();
    const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
    await p.goto(BASE + '/app.html#sample'); await p.waitForSelector('body.ready'); await p.waitForTimeout(500);
    const topId = await p.evaluate(() => store.plan.tables.find(t => t.name === 'Top Table').id);
    await p.evaluate(id => { setSeats(id, 8); focusTable(id); }, topId);
    await p.waitForTimeout(600);
    const cdp = n === 'mobile' ? await c.newCDPSession(p) : null;
    const t = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    const slotBox = side => p.evaluate(([id, side]) => { document.body.classList.add('dragging-guest'); const r = document.querySelector(`.table-wrap[data-table="${id}"] .end-slot[data-end="${side}"]`).getBoundingClientRect(); document.body.classList.remove('dragging-guest'); return { x: r.x, y: r.y, width: r.width, height: r.height }; }, [topId, side]);
    const drag = async (src, dst) => {
      const sx = src.x + src.width / 2, sy = src.y + src.height / 2, dx = dst.x + dst.width / 2, dy = dst.y + dst.height / 2;
      if (cdp) { await t('touchStart', sx, sy); for (let i = 1; i <= 15; i++) { await t('touchMove', sx + (dx - sx) * i / 15, sy + (dy - sy) * i / 15); await p.waitForTimeout(16); } await t('touchEnd'); }
      else { await p.mouse.move(sx, sy); await p.mouse.down(); await p.mouse.move(dx, dy, { steps: 15 }); await p.mouse.up(); }
      await p.waitForTimeout(400);
    };
    const top = () => p.evaluate(id => { const t = findTable(store.plan, id); return { n: t.seats.length, ends: t.ends || null, first: t.seats[0]?.name || null, last: t.seats.at(-1)?.name || null, guests: guestsOf(t).length }; }, topId);
    // 1. drag Tom Reid to the left end
    await drag(await p.locator('.label', { hasText: 'Tom' }).first().boundingBox(), await slotBox('left'));
    let s = await top();
    ok(s.n === 8 && s.ends?.left && !s.ends?.right && s.first === 'Tom Reid', `${n}: Tom to left end, still 8 seats ${JSON.stringify(s)}`);
    const geo = await p.evaluate(id => { const w = document.querySelector(`.table-wrap[data-table="${id}"]`); const sf = w.querySelector('.surface').getBoundingClientRect(); const seats = [...w.querySelectorAll('.seat:not(.end-slot)')].map(e => e.getBoundingClientRect()); const above = seats.filter(r => r.bottom < sf.top).length, below = seats.filter(r => r.top > sf.bottom).length, left = seats.filter(r => r.right < sf.left).length, right = seats.filter(r => r.left > sf.right).length; return { above, below, left, right }; }, topId);
    ok(geo.left === 1 && geo.right === 0 && geo.above === 4 && geo.below === 3, `${n}: layout 1 at left end, 4 + 3 along sides ${JSON.stringify(geo)}`);
    if (n === 'mobile') await p.screenshot({ path: OUT + 'ends-mobile.png' }); else { const bb = await p.locator(`.table-wrap[data-table="${topId}"]`).boundingBox(); await p.screenshot({ path: OUT + 'ends-desktop.png', clip: { x: bb.x - 120, y: bb.y - 20, width: bb.width + 240, height: bb.height + 40 } }); }
    // 2. move Tom away -> empty end chair remains
    const dst = await p.locator('.table-wrap', { hasText: 'Work' }).locator('.surface').boundingBox();
    await drag(await p.locator('.label', { hasText: 'Tom' }).first().boundingBox(), dst);
    s = await top();
    ok(s.n === 8 && s.ends?.left && s.first === null, `${n}: Tom moved away, empty end chair stays ${JSON.stringify(s)}`);
    // 3. − removes the empty end chair first
    await p.evaluate(id => changeSeats(id, -1), topId); s = await top();
    ok(s.n === 7 && !s.ends, `${n}: − removes the empty end chair ${JSON.stringify(s)}`);
    await p.evaluate(() => store.undo()); s = await top();
    ok(s.n === 8 && s.ends?.left, `${n}: undo brings it back`);
    // 4. right end on a full table from another table: grows by one
    await p.evaluate(id => setSeats(id, 5), topId); s = await top();
    ok(s.n === 5 && s.guests === 5 && !s.ends, `${n}: down to a full 5 (${JSON.stringify(s)})`);
    await drag(await p.locator('.label', { hasText: 'Lucy' }).first().boundingBox(), await slotBox('right'));
    s = await top();
    ok(s.n === 6 && s.ends?.right && s.last === 'Lucy Hall', `${n}: full table gets Lucy at right end, 6 seats ${JSON.stringify(s)}`);
    // 5. neighbours: right end next to last of both rows
    const nb = await p.evaluate(id => { const t = findTable(store.plan, id); return neighbourSeats(t, t.seats.length - 1).map(i => t.seats[i].name); }, topId);
    ok(nb.length === 2, `${n}: right end neighbours ${nb}`);
    // 6. share link + reload keep ends
    const rt = await p.evaluate(() => { const t = unpackPlan(JSON.parse(JSON.stringify(packPlan(store.plan)))).tables.find(t => t.name === 'Top Table'); return t.ends; });
    ok(rt && rt.right && !rt.left, `${n}: share link keeps ends ${JSON.stringify(rt)}`);
    await p.reload(); await p.waitForSelector('body.ready'); await p.waitForTimeout(300);
    s = await top();
    ok(s.ends?.right && s.last === 'Lucy Hall', `${n}: saved and reloaded ${JSON.stringify(s)}`);
    // 7. shape change clears ends
    await p.evaluate(id => setShape(id, 'round'), topId); s = await top();
    ok(!s.ends && s.n === 6, `${n}: round table has no ends`);
    ok(errs.length === 0, `${n}: no console errors ${errs.join(' | ')}`);
    await c.close();
  }
  await b.close();
})();
