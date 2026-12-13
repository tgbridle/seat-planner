const BASE = process.env.BASE_URL || 'http://localhost:8080';
const OUT = require('path').join(__dirname, 'output') + '/';
const { chromium, devices } = require('playwright');
const ok = (c, m) => console.log((c ? 'PASS ' : 'FAIL ') + m);
(async () => {
  const b = await chromium.launch();
  for (const n of ['desktop', 'mobile']) {
    const c = await b.newContext(n === 'mobile' ? { ...devices['Pixel 7'] } : { viewport: { width: 1400, height: 900 } });
    const p = await c.newPage();
    const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
    await p.goto(BASE + '/app.html#sample'); await p.waitForSelector('body.ready'); await p.waitForTimeout(400);
    const cdp = n === 'mobile' ? await c.newCDPSession(p) : null;
    const t = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    const drag = async (src, dst) => {
      const sx = src.x + src.width / 2, sy = src.y + src.height / 2, dx = dst.x + dst.width / 2, dy = dst.y + dst.height / 2;
      if (cdp) { await t('touchStart', sx, sy); for (let i = 1; i <= 15; i++) { await t('touchMove', sx + (dx - sx) * i / 15, sy + (dy - sy) * i / 15); await p.waitForTimeout(16); } await t('touchEnd'); }
      else { await p.mouse.move(sx, sy); await p.mouse.down(); await p.mouse.move(dx, dy, { steps: 15 }); await p.mouse.up(); }
      await p.waitForTimeout(400);
    };
    const setup = () => p.evaluate(() => { const t = store.plan.tables.find(t => t.name === 'Top Table'); setSeats(t.id, 8); const tom = t.seats.find(g => g && g.name === 'Tom Reid').id; moveGuest(tom, { tableId: t.id, end: 'right' }); focusTable(t.id); return t.id; });
    let id = await setup(); await p.waitForTimeout(600);
    const st = () => p.evaluate(id => { const t = findTable(store.plan, id); return { seats: t.seats.map(g => g ? g.name.split(' ')[0] : '_').join(','), n: t.seats.length, ends: t.ends || null }; }, id);
    const wrap = p.locator(`.table-wrap[data-table="${id}"]`);
    // a) onto an empty side seat: sits there, empty end chair stays
    await drag(await wrap.locator('.label', { hasText: 'Tom' }).boundingBox(), await wrap.locator('.seat.open').first().boundingBox());
    let s = await st();
    ok(s.n === 8 && s.ends?.right && s.seats.endsWith(',_') && s.seats.includes('Tom'), `${n}: end -> empty side seat, end chair stays ${JSON.stringify(s)}`);
    await p.evaluate(() => store.undo()); await p.waitForTimeout(300);
    s = await st(); ok(s.ends?.right && s.seats.endsWith('Tom'), `${n}: undo puts Tom back at the end`);
    // b) onto own table top: back to sides with the chair
    await drag(await wrap.locator('.label', { hasText: 'Tom' }).boundingBox(), await wrap.locator('.surface').boundingBox());
    s = await st();
    ok(s.n === 8 && !s.ends && s.seats.includes('Tom'), `${n}: end -> table top, back to the sides ${JSON.stringify(s)}`);
    ok(errs.length === 0, `${n}: no console errors ${errs.join(' | ')}`);
    await c.close();
  }
  await b.close();
})();
