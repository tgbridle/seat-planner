const BASE = process.env.BASE_URL || 'http://localhost:8080';
const OUT = require('path').join(__dirname, 'output') + '/';
const { chromium, devices } = require('playwright');
const ok = (c, m) => console.log((c ? 'PASS ' : 'FAIL ') + m);
(async () => {
  const b = await chromium.launch();
  for (const n of ['mobile', 'desktop']) {
    const c = await b.newContext(n === 'mobile' ? { ...devices['Pixel 7'], colorScheme: 'dark' } : { viewport: { width: 1400, height: 900 } });
    const p = await c.newPage();
    const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
    await p.goto(BASE + '/app.html#sample'); await p.waitForSelector('body.ready'); await p.waitForTimeout(500);
    const id = await p.evaluate(() => { store.commit(p => { p.tables = []; p.unseated = []; }); const [id] = addTables(1, 'rect', 8); viewport.fit(); viewport.zoomTo && viewport.zoomTo(0.62); return id; });
    await p.waitForTimeout(500);
    const cdp = n === 'mobile' ? await c.newCDPSession(p) : null;
    const t = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    const ctr = async loc => { const r = await loc.boundingBox(); return [r.x + r.width / 2, r.y + r.height / 2]; };
    const wrap = p.locator(`.table-wrap[data-table="${id}"]`);
    let shotNo = 0;
    const drag = async (src, dstFn, shot) => {
      const [sx, sy] = await ctr(src);
      if (cdp) { await t('touchStart', sx, sy); await t('touchMove', sx + 10, sy + 10); await p.waitForTimeout(50); }
      else { await p.mouse.move(sx, sy); await p.mouse.down(); await p.mouse.move(sx + 15, sy + 15, { steps: 3 }); await p.waitForTimeout(80); }
      const [dx, dy] = await dstFn();
      if (cdp) { for (let i = 1; i <= 12; i++) { await t('touchMove', sx + (dx - sx) * i / 12, sy + (dy - sy) * i / 12); await p.waitForTimeout(16); } }
      else await p.mouse.move(dx, dy, { steps: 12 });
      await p.waitForTimeout(120);
      const marks = await p.locator('.gap-mark').count();
      if (shot) { const r = await wrap.locator('.surface').boundingBox(); await p.screenshot({ path: OUT + `${shot}-${n}.png`, clip: { x: Math.max(0, r.x - 80), y: r.y - 90, width: r.width + 160, height: r.height + 180 } }); }
      if (cdp) await t('touchEnd'); else await p.mouse.up();
      await p.waitForTimeout(400);
      return marks;
    };
    const st = () => p.evaluate(id => { const t = findTable(store.plan, id); const [s, e] = sideRange(t); const tt = Math.ceil((e - s) / 2); const f = x => x ? x.name[0] : '_';
      return { top: t.seats.slice(s, s + tt).map(f).join(''), bot: t.seats.slice(s + tt, e).map(f).join(''), L: t.ends && t.ends.left ? f(t.seats[0]) : null, R: t.ends && t.ends.right ? f(t.seats.at(-1)) : null, n: t.seats.length }; }, id);
    const gapBetween = (a, bIdx) => async () => { const [ax, ay] = await ctr(wrap.locator(`.seat[data-index="${a}"]`)); const [bx] = await ctr(wrap.locator(`.seat[data-index="${bIdx}"]`)); return [(ax + bx) / 2, ay]; };
    // --- empty seats (Tom's screenshot) ---
    await drag(wrap.locator('.seat.open[data-index="5"]'), () => ctr(wrap.locator('.end-slot[data-end="right"]')));
    let s = await st(); ok(s.R === '_' && s.n === 8, `${n}: empty seat to the right end ${JSON.stringify(s)}`);
    let m = await drag(wrap.locator('.seat.open').last(), gapBetween(4, 5), 'gap-chair');
    s = await st(); ok(!s.R && s.n === 8 && s.bot.length === 4, `${n}: end seat dropped in the gap on the long side goes back (line shown: ${m}) ${JSON.stringify(s)}`);
    // --- people ---
    await p.evaluate(id => { store.commit(p => { const t = findTable(p, id); 'ABCDEFGH'.split('').forEach((c, i) => t.seats[i] = { id: 'g' + c, name: c + ' Person' }); }); }, id);
    await p.waitForTimeout(300);
    const guest = c => wrap.locator(`.seat[data-guest="g${c}"]`);
    await drag(guest('B'), () => ctr(wrap.locator('.end-slot[data-end="right"]')));
    s = await st(); ok(s.R === 'B' && s.n === 8, `${n}: B to the right end ${JSON.stringify(s)}`);
    // back between E and F on the bottom (seat circles' gap)
    const between = (x, y) => async () => { const [ax, ay] = await ctr(guest(x)); const [bx] = await ctr(guest(y)); return [(ax + bx) / 2, ay]; };
    m = await drag(guest('B'), between('F', 'G'), 'gap-person');
    s = await st(); ok(!s.R && s.n === 8 && /FBG/.test(s.bot), `${n}: B from the end into the gap between F and G (line shown: ${m}) ${JSON.stringify(s)}`);
    await p.evaluate(() => store.undo()); await p.waitForTimeout(300);
    s = await st(); ok(s.R === 'B', `${n}: undo puts B back at the end`);
    // onto a person on the top row
    await drag(guest('B'), () => ctr(guest('C')));
    s = await st(); ok(!s.R && s.n === 8 && s.top.includes('B'), `${n}: B from the end onto C on the top row ${JSON.stringify(s)}`);
    await p.evaluate(() => store.undo()); await p.waitForTimeout(300);
    // onto the table top (upper half, left part)
    await drag(guest('B'), async () => { const r = await wrap.locator('.surface').boundingBox(); return [r.x + r.width * 0.2, r.y + r.height * 0.25]; });
    s = await st(); ok(!s.R && s.top[1] === 'B', `${n}: B from the end onto the table top goes to the top row where dropped (2nd of 4) ${JSON.stringify(s)}`);
    // side person along the side into a gap
    const row0 = (await st()).top; const [p3, p4] = [row0[2], row0[3]];
    await drag(guest(row0[0]), between(p3, p4));
    s = await st(); ok(s.top === row0[1] + p3 + row0[0] + p4, `${n}: ${row0[0]} moved along the top row between ${p3} and ${p4}: ${row0} -> ${s.top} / ${s.bot}`);
    // dropping on its own spot does nothing
    const before = JSON.stringify(await st());
    await drag(guest(row0[1]), () => ctr(guest(row0[1])));
    ok(JSON.stringify(await st()) === before, `${n}: dropping someone on their own seat changes nothing`);
    // another table's guest still joins
    const id2 = await p.evaluate(() => { const [id] = addTables(1, 'round', 6); store.commit(p => { findTable(p, id).seats[0] = { id: 'gZ', name: 'Zed Other' }; }); viewport.fit(); return id; });
    await p.waitForTimeout(500);
    await drag(p.locator('.seat[data-guest="gZ"]'), () => ctr(wrap.locator('.surface')));
    s = await st(); ok(s.n === 9 && (s.top + s.bot).includes('Z'), `${n}: a guest from another table dropped on it joins ${JSON.stringify(s)}`);
    ok(errs.length === 0, `${n}: no console errors ${errs.join(' | ')}`);
    await c.close();
  }
  await b.close();
})();
