const BASE = process.env.BASE_URL || 'http://localhost:8080';
const OUT = require('path').join(__dirname, 'output') + '/';
const { chromium, devices } = require('playwright');
const ok = (c, m) => console.log((c ? 'PASS ' : 'FAIL ') + m);
(async () => {
  const b = await chromium.launch();
  for (const n of ['mobile', 'desktop']) {
    const c = await b.newContext(n === 'mobile' ? { ...devices['Pixel 7'] } : { viewport: { width: 1400, height: 900 } });
    const p = await c.newPage();
    const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
    await p.goto(BASE + '/app.html#sample'); await p.waitForSelector('body.ready'); await p.waitForTimeout(800);
    const cdp = n === 'mobile' ? await c.newCDPSession(p) : null;
    const t = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    const ctr = b => [b.x + b.width / 2, b.y + b.height / 2];
    // dst can be a function evaluated after the drag starts (end spots only appear then)
    const drag = async (src, dst, off = [0, 0]) => {
      const [sx, sy] = ctr(await src.boundingBox());
      if (cdp) {
        await t('touchStart', sx, sy); await t('touchMove', sx + 12, sy + 12); await p.waitForTimeout(50);
        const [dx, dy] = ctr(await dst().boundingBox()); const tx = dx + off[0], ty = dy + off[1];
        for (let i = 1; i <= 12; i++) { await t('touchMove', sx + (tx - sx) * i / 12, sy + (ty - sy) * i / 12); await p.waitForTimeout(16); }
        await t('touchEnd');
      } else {
        await p.mouse.move(sx, sy); await p.mouse.down(); await p.mouse.move(sx + 15, sy + 15, { steps: 3 }); await p.waitForTimeout(80);
        const [dx, dy] = ctr(await dst().boundingBox());
        await p.mouse.move(dx, dy, { steps: 12 }); await p.mouse.up();
      }
      await p.waitForTimeout(350);
    };
    const id = await p.evaluate(() => store.plan.tables.find(t => t.name === 'Top Table').id);
    const st = () => p.evaluate(id => { const t = findTable(store.plan, id); return { s: t.seats.map(g => g ? g.name.split(' ')[0] : '_').join(','), n: t.seats.length, ends: t.ends || null }; }, id);
    const wrap = p.locator(`.table-wrap[data-table="${id}"]`);
    const seat = name => wrap.locator('.seat[data-guest]', { hasText: name });
    let s = await st(); console.log(n, 'start', JSON.stringify(s));
    // 1. guest to right end, finger landing 7px off the tiny spot (phone only)
    await drag(seat('EC'), () => wrap.locator('.end-slot[data-end="right"]'), cdp ? [7, -6] : [0, 0]);
    s = await st(); ok(s.ends?.right && s.s.endsWith('Emma') && s.n === 6, `${n}: guest to the end (near miss on phone) ${JSON.stringify(s)}`);
    // 2. from the end onto Tom on the long side: takes Tom's place
    const before = s.s.split(',').indexOf('Tom');
    await drag(seat('EC'), () => seat('TR'));
    s = await st(); ok(!s.ends && s.n === 6 && s.s.split(',').indexOf('Emma') === before && s.s.includes('Tom'), `${n}: end -> onto a person on the side takes their place ${JSON.stringify(s)}`);
    await p.evaluate(() => store.undo()); await p.waitForTimeout(300);
    s = await st(); ok(s.ends?.right && s.s.endsWith('Emma'), `${n}: undo back at end`);
    // 3. side guest onto another side guest of same table
    await p.evaluate(() => store.undo()); await p.waitForTimeout(300);
    s = await st(); const order0 = s.s;
    await drag(seat('JO'), () => seat('SO'));
    s = await st(); ok(s.s.split(',').indexOf('James') === order0.split(',').indexOf('Samuel') && s.n === 6, `${n}: side guest takes another's place ${order0} -> ${s.s}`);
    await p.evaluate(() => store.undo()); await p.waitForTimeout(300);
    // 4. empty chairs: make 8 seats, drag an empty one to the left end
    await p.evaluate(id => setSeats(id, 8), id); await p.waitForTimeout(400);
    await drag(wrap.locator('.seat.open').first(), () => wrap.locator('.end-slot[data-end="left"]'), cdp ? [-6, 6] : [0, 0]);
    s = await st(); ok(s.ends?.left && !s.ends.right && s.s.startsWith('_,') && s.n === 8 && (s.s.match(/_/g) || []).length === 2, `${n}: empty chair dragged to the left end ${JSON.stringify(s)}`);
    // only this table's end spots showed? (checked indirectly: drop worked). Now drag empty end chair to right end
    await drag(wrap.locator('.seat.open').first(), () => wrap.locator('.end-slot[data-end="right"]'));
    s = await st(); ok(s.ends?.right && !s.ends.left && s.s.endsWith(',_') && s.n === 8, `${n}: empty end chair moved to the other end ${JSON.stringify(s)}`);
    // back to the sides by dropping on the table
    await drag(wrap.locator('.seat.open').last(), () => wrap.locator('.surface'));
    s = await st(); ok(!s.ends && s.n === 8, `${n}: empty end chair back to the sides ${JSON.stringify(s)}`);
    // 5. tap on an empty seat still opens the picker
    if (cdp) { await wrap.locator('.seat.open').first().tap(); } else { await wrap.locator('.seat.open').first().click(); }
    await p.waitForTimeout(300);
    ok(await p.locator('.picker:visible, #picker:visible').count() > 0, `${n}: tapping an empty seat still opens Add guest`);
    await p.keyboard.press('Escape'); await p.waitForTimeout(200);
    // 6. guest from another table dropped on a guest here joins this table
    const fam = p.locator('.seat[data-guest]', { hasText: 'GO' });
    await drag(fam, () => seat('TR'));
    s = await st(); ok(s.s.includes('Grace') && s.n === 8, `${n}: guest from another table dropped on a person joins ${JSON.stringify(s)}`);
    await p.screenshot({ path: OUT + `ends4-${n}.png` });
    ok(errs.length === 0, `${n}: no console errors ${errs.join(' | ')}`);
    await c.close();
  }
  await b.close();
})();
