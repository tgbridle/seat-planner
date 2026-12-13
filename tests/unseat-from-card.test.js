const BASE = process.env.BASE_URL || 'http://localhost:8080';
const OUT = require('path').join(__dirname, 'output') + '/';
const { chromium, devices } = require('playwright');
const ok = (c, m) => console.log((c ? 'PASS ' : 'FAIL ') + m);
(async () => {
  const b = await chromium.launch();
  for (const n of ['mobile', 'desktop']) {
    const c = await b.newContext(n === 'mobile' ? { ...devices['Pixel 7'] } : { viewport: { width: 1400, height: 900 } });
    const p = await c.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.goto(BASE + '/app.html#sample'); await p.waitForSelector('body.ready'); await p.waitForTimeout(600);
    const lab = p.locator('.label', { hasText: 'Tom' }).first();
    if (n === 'mobile') await lab.tap(); else await lab.click();
    await p.waitForTimeout(300);
    const btns = await p.locator('#card .card-foot button').allInnerTexts();
    await p.locator('#card .card-foot button', { hasText: 'Unseat' }).click(); await p.waitForTimeout(300);
    const r = await p.evaluate(() => ({ unseated: store.plan.unseated.some(g => g.name === 'Tom Reid'), exists: allGuests(store.plan).some(g => g.name === 'Tom Reid') }));
    ok(r.unseated && r.exists, `${n}: card buttons ${JSON.stringify(btns)}; Unseat keeps Tom, now unseated ${JSON.stringify(r)}`);
    ok((await p.locator('#toast').innerText()).includes('moved to the Guest list'), `${n}: toast shown`);
    if (n === 'mobile') await p.screenshot({ path: OUT + 'unseat-card.png' });
    await p.evaluate(() => store.undo()); await p.waitForTimeout(200);
    ok(await p.evaluate(() => !store.plan.unseated.some(g => g.name === 'Tom Reid')), `${n}: undo seats Tom again`);
    ok(!errs.length, `${n}: no errors ${errs}`);
    await c.close();
  }
  await b.close();
})();
