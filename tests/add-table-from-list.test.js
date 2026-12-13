const BASE = process.env.BASE_URL || 'http://localhost:8080';
const OUT = require('path').join(__dirname, 'output') + '/';
const { chromium, devices } = require('playwright');
const ok = (n, v) => console.log((v ? 'PASS ' : 'FAIL ') + n);
(async () => {
  const b = await chromium.launch();
  const c = await b.newContext({...devices['Pixel 7'], colorScheme:'dark'}); const p = await c.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type()==='error') errs.push(m.text()); });
  await p.goto(BASE + '/app.html#sample'); await p.waitForTimeout(3500);
  const n0 = await p.evaluate(() => store.plan.tables.length);
  // remember where the plan was looking
  await p.click('#listTab'); await p.waitForTimeout(300);
  await p.locator('.add-table-row').scrollIntoViewIfNeeded(); await p.locator('.add-table-row').tap(); await p.waitForTimeout(500);
  ok('table added', await p.evaluate(() => store.plan.tables.length) === n0 + 1);
  ok('still on Guest list tab', await p.evaluate(() => document.body.dataset.view) === 'list' && await p.locator('#panel').isVisible());
  const name = await p.evaluate(() => store.plan.tables.at(-1).name);
  const g = p.locator(`.group[data-table]`).last();
  const box = await g.boundingBox();
  ok('new table in view in the list', box.y >= 0 && box.y < 915);
  ok('highlighted', await g.evaluate(n => n.classList.contains('just-added')));
  ok('toast: ' + await p.locator('#toast').innerText().then(t => t.replace(/\n/g,' ')), (await p.locator('#toast').innerText()).includes(name + ' added'));
  await p.screenshot({path:OUT+'addt-list.png'});
  // add a guest to it from the list still works
  await g.locator('.add-guest-row').tap(); await p.keyboard.type('Pat New'); await p.keyboard.press('Enter'); await p.waitForTimeout(300);
  ok('add guest to new table from list', await p.evaluate(n => store.plan.tables.find(t=>t.name===n).seats.some(s=>s&&s.name==='Pat New'), name));
  // undo removes guest, undo again removes table
  await p.click('#undo'); await p.click('#undo'); await p.waitForTimeout(200);
  ok('undo removes it', await p.evaluate(() => store.plan.tables.length) === n0);
  await p.click('#redo'); await p.waitForTimeout(200);
  // View on plan
  await p.locator('.add-table-row').tap(); await p.waitForTimeout(300);
  await p.locator('#toast button').tap(); await p.waitForTimeout(500);
  const id = await p.evaluate(() => store.plan.tables.at(-1).id);
  ok('"View on plan" switches tab and selects it', await p.evaluate(() => document.body.dataset.view) === 'plan' && await p.locator('#tableBar').isVisible());
  const wb = await p.locator(`.table-wrap[data-table="${id}"]`).boundingBox();
  ok('new table is on screen on the plan', wb && wb.x > -wb.width && wb.x < 412 && wb.y > 0 && wb.y < 915);
  const overlap = await p.evaluate(() => { const r=[...document.querySelectorAll('.table-wrap .surface')].map(n=>n.getBoundingClientRect()); let o=0; for(let i=0;i<r.length;i++)for(let j=i+1;j<r.length;j++){const a=r[i],b=r[j]; if(a.left<b.right&&b.left<a.right&&a.top<b.bottom&&b.top<a.bottom)o++;} return o; });
  ok('no overlapping tables', overlap === 0);
  await p.screenshot({path:OUT+'addt-plan.png'});
  // plan tab's Add table still behaves as before
  await p.click('#addTable'); await p.waitForTimeout(300);
  ok('Add table on plan tab stays on plan', await p.evaluate(() => document.body.dataset.view) === 'plan');
  await p.reload(); await p.waitForTimeout(1500);
  ok('autosaved', await p.evaluate(() => store.plan.tables.length) === n0 + 3);
  ok('phone: no console errors', errs.length === 0); if (errs.length) console.log(errs);
  await c.close();
  const d = await b.newContext({viewport:{width:1400,height:900}}); const q = await d.newPage();
  const de=[]; q.on('pageerror', e => de.push(e.message));
  await q.goto(BASE + '/app.html#sample'); await q.waitForTimeout(1200);
  await q.locator('.add-table-row').click(); await q.waitForTimeout(400);
  ok('desktop: list Add table selects it on the plan (unchanged)', await q.locator('.table-wrap.selected').count() === 1);
  ok('desktop: no errors', de.length === 0);
  await b.close();
})();
