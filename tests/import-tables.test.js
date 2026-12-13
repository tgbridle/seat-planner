const BASE = process.env.BASE_URL || 'http://localhost:8080';
const OUT = require('path').join(__dirname, 'output') + '/';
const { chromium, devices } = require('playwright');
const ok = (c, m) => console.log((c ? 'PASS ' : 'FAIL ') + m);
const first = ["Amy","Ben","Cara","Dan","Eve","Finn","Gia","Hugo","Isla","Jack"], last = ["Smith","Jones","Patel"];
const names = []; for (const l of last) for (const f of first) names.push(`${f} ${l}`);
(async () => {
  const b = await chromium.launch();
  for (const mode of ['phone', 'desk']) {
    const ctx = await b.newContext(mode === 'phone' ? { ...devices['Pixel 7'], colorScheme: 'dark' } : { viewport: { width: 1400, height: 900 } });
    const pg = await ctx.newPage();
    const errs = []; pg.on('pageerror', e => errs.push(e.message)); pg.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
    await pg.goto(BASE + '/app.html');
    await pg.waitForSelector('body.ready'); await pg.waitForTimeout(300);
    await pg.getByText('Add my guest list').click(); await pg.waitForTimeout(200);
    await pg.locator('.paste-box').fill(names.join('\n'));
    await pg.getByRole('button', { name: 'Continue' }).click(); await pg.waitForTimeout(300);
    const st = () => pg.evaluate(() => ({ mode: dialog.querySelector('input[name=mode]:checked').value, detail: dialog.querySelector('input[value=tables]').closest('label').querySelector('span').textContent, count: dialog.querySelector('.import-stepper input').value }));
    let s = await st();
    ok(s.mode === 'tables' && s.count === '1' && /One table of 30 seats/.test(s.detail), `${mode}: default one table of 30 (${s.detail})`);
    await pg.screenshot({ path: OUT + `imp3-dialog-${mode}.png` });
    const plus = pg.locator('.import-stepper button[aria-label="More"]');
    await plus.click(); await plus.click(); await pg.waitForTimeout(100);
    s = await st();
    ok(s.mode === 'tables' && s.count === '3' && /3 tables of 10 seats/.test(s.detail), `${mode}: + + gives 3 tables of 10 (${s.detail})`);
    await pg.locator('.import-stepper input').fill('4'); await pg.locator('.import-stepper input').press('Tab'); await pg.waitForTimeout(100);
    s = await st(); ok(/4 tables of 8 seats/.test(s.detail), `${mode}: typing 4 -> ${s.detail}`);
    await pg.locator('.import-stepper button[aria-label="Fewer"]').click(); await pg.waitForTimeout(100);
    if (mode === 'phone') await pg.screenshot({ path: OUT + `imp3-dialog3-${mode}.png` });
    await pg.locator('#dialog .btn.primary').click(); await pg.waitForTimeout(600);
    const t = await pg.evaluate(() => store.plan.tables.map(t => `${t.name} ${t.seats.filter(Boolean).length}/${t.seats.length}`));
    console.log('   ', t.join(', '));
    ok(t.length === 3 && t.every(x => / 10\/10$/.test(x)), `${mode}: 3 tables, 10 each, Table 1 reused`);
    // labels: all two-word names on two lines
    const lab = await pg.evaluate(() => [...document.querySelectorAll('.label .gtext')].map(g => { const sp = [...g.children]; return sp.length === 2 && sp[1].getBoundingClientRect().top > sp[0].getBoundingClientRect().top + 2; }));
    ok(lab.length === 30 && lab.every(Boolean), `${mode}: every first/last name on two lines`);
    const ov = await pg.evaluate(() => { const r = [...document.querySelectorAll('.label, .table-wrap .surface')].map(n => n.getBoundingClientRect()); let c = 0; for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) { const a = r[i], d = r[j]; if (a.left < d.right - 1 && d.left < a.right - 1 && a.top < d.bottom - 1 && d.top < a.bottom - 1) c++; } return c; });
    ok(ov === 0, `${mode}: no labels overlap (${ov})`);
    await pg.screenshot({ path: OUT + `imp3-result-${mode}.png` });
    // one big table of 30
    await pg.evaluate(() => store.undo()); await pg.waitForTimeout(200);
    await pg.evaluate(() => startImport()); await pg.waitForTimeout(200);
    await pg.locator('.paste-box').fill(names.join('\n'));
    await pg.getByRole('button', { name: 'Continue' }).click(); await pg.waitForTimeout(200);
    await pg.locator('#dialog .btn.primary').click(); await pg.waitForTimeout(600);
    const t1 = await pg.evaluate(() => store.plan.tables.map(t => `${t.name} ${t.seats.filter(Boolean).length}/${t.seats.length}`));
    ok(t1.length === 1 && t1[0] === 'Table 1 30/30', `${mode}: default import -> ${t1}`);
    await pg.screenshot({ path: OUT + `imp3-big-${mode}.png` });
    ok(errs.length === 0, `${mode}: no console errors ${errs.join(' | ')}`);
    await ctx.close();
  }
  await b.close();
})();
