const BASE = process.env.BASE_URL || 'http://localhost:8080';
const OUT = require('path').join(__dirname, 'output') + '/';
const { chromium, devices } = require('playwright');
const ok = (c, m) => console.log((c ? 'PASS ' : 'FAIL ') + m);
const rows = [["Name","Group"]];
const add = (g, n) => { for (let i = 1; i <= n; i++) rows.push([`${g.split(' ')[0]} Guest ${i}`, g]); };
add("Family", 12); add("Uni mates", 8); add("Work", 6); add("School friends", 3);
rows.push(["Lonely Larry", ""]);
const tsv = rows.map(r => r.join("\t")).join("\n");
(async () => {
  const b = await chromium.launch();
  for (const mode of ['phone', 'desk']) {
    const ctx = await b.newContext(mode === 'phone' ? { ...devices['Pixel 7'], colorScheme: 'dark' } : { viewport: { width: 1400, height: 900 } });
    const pg = await ctx.newPage();
    const errs = []; pg.on('pageerror', e => errs.push(e.message)); pg.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
    await pg.goto(BASE + '/app.html');
    await pg.waitForSelector('body.ready'); await pg.waitForTimeout(300);
    // first visit: welcome -> Add my guest list
    await pg.getByText('Add my guest list').click();
    await pg.waitForTimeout(300);
    if (mode === 'phone') await pg.screenshot({ path: OUT + 'imp-paste-phone.png' });
    await pg.locator('.paste-box').fill(tsv);
    await pg.getByRole('button', { name: 'Continue' }).click();
    await pg.waitForTimeout(300);
    const d = await pg.evaluate(() => ({ text: dialog.innerText, mode: dialog.querySelector('input[name=mode]:checked').value }));
    console.log(d.text.split('\n').filter(Boolean).slice(0, 14).join(' / '));
    ok(d.mode === 'group', `${mode}: defaults to each group at its own table`);
    await pg.screenshot({ path: OUT + `imp-dialog-${mode}.png`, fullPage: false });
    await pg.locator('#dialog .btn.primary').click();
    await pg.waitForTimeout(600);
    const t = await pg.evaluate(() => store.plan.tables.map(t => `${t.name}: ${t.seats.filter(Boolean).length}/${t.seats.length} [${[...new Set(t.seats.filter(Boolean).map(g => g.name.split(' ')[0]))]}]`));
    console.log('   ' + t.join('\n   '));
    const plan = await pg.evaluate(() => ({ unseated: store.plan.unseated.length, names: store.plan.tables.map(t => t.name) }));
    ok(plan.names.includes('Family 1') && plan.names.includes('Family 2') && plan.names.includes('Uni mates') && plan.names.includes('Work') && plan.names.includes('School friends'), `${mode}: tables named after groups`);
    ok(!plan.names.includes('Table 1'), `${mode}: starting empty Table 1 reused`);
    ok(plan.unseated === 0, `${mode}: everyone seated`);
    await pg.screenshot({ path: OUT + `imp-result-${mode}.png` });
    await pg.evaluate(() => store.undo()); await pg.waitForTimeout(200);
    ok(await pg.evaluate(() => store.plan.tables.length === 1 && allGuests(store.plan).length === 0), `${mode}: undo reverts the import`);
    // plain text headings, auto mode keep-together, and none
    await pg.evaluate(() => startImport()); await pg.waitForTimeout(200);
    await pg.locator('.paste-box').fill("Family\nMum\nDad\n\nUni friends:\nSarah Jones\nTom Reid\nKate (vegan)\nJoe Bloggs");
    await pg.getByRole('button', { name: 'Continue' }).click(); await pg.waitForTimeout(200);
    const d2 = await pg.evaluate(() => dialog.innerText);
    ok(/2 groups/.test(d2) && /Family\s*2/.test(d2) && /Uni friends\s*4/.test(d2), `${mode}: headings list summary ${JSON.stringify(d2.split('\n').filter(Boolean).slice(0,6))}`);
    await pg.locator('#dialog .btn.primary').click(); await pg.waitForTimeout(400);
    const kate = await pg.evaluate(() => allGuests(store.plan).find(g => g.name === 'Kate'));
    ok(kate && kate.note === 'vegan', `${mode}: (vegan) kept as a note`);
    ok(errs.length === 0, `${mode}: no console errors ${errs.join(' | ')}`);
    await ctx.close();
  }
  await b.close();
})();
