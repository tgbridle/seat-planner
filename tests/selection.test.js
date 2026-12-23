const BASE = process.env.BASE_URL || 'http://localhost:8080';
const OUT = require('path').join(__dirname, 'output') + '/';
const { chromium, devices } = require('playwright');
const ok = (name, v) => console.log((v ? 'PASS ' : 'FAIL ') + name);
(async () => {
  const b = await chromium.launch();
  // ---------- phone (touch) ----------
  const c = await b.newContext({...devices['Pixel 7'], colorScheme:'dark'}); const p = await c.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type()==='error') errs.push(m.text()); });
  await p.goto(BASE + '/app.html#sample'); await p.waitForTimeout(3500);
  const bar = () => p.locator('#tableBar').isVisible();
  const fam = p.locator('.table-wrap', {hasText:'Family'});
  await fam.locator('.tcount').tap(); await p.waitForTimeout(200);
  ok('phone: tap table top shows its options', await bar());
  await fam.locator('.label', {hasText:'Grace'}).tap(); await p.waitForTimeout(300);
  ok('phone: tap guest opens card', await p.locator('#card').isVisible());
  ok('phone: ...and hides table options', !(await bar()));
  await p.screenshot({path:OUT+'sel-phone-card.png'});
  await p.locator('#card .card-head .icon-btn').tap(); await p.waitForTimeout(200);
  await fam.locator('.tcount').tap(); await p.waitForTimeout(200);
  await fam.locator('.add-pill').tap(); await p.waitForTimeout(300);
  ok('phone: Add guest opens picker without options', await p.locator('#picker').isVisible() && !(await bar()));
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  await fam.locator('.seat.open').first().tap(); await p.waitForTimeout(300);
  ok('phone: empty seat opens picker, no options', await p.locator('#picker').isVisible() && !(await bar()));
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  await fam.locator('.tcount').tap(); await p.waitForTimeout(200);
  await p.locator('.topbar .event-name').tap({position:{x:5,y:5}}).catch(()=>{}); await p.waitForTimeout(200);
  ok('phone: tap top bar deselects', !(await bar()));
  await p.keyboard.press('Escape');
  await fam.locator('.tcount').tap(); await p.waitForTimeout(200);
  await p.locator('#floor').tap({position:{x:380,y:420}}); await p.waitForTimeout(200);
  ok('phone: tap empty floor deselects', !(await bar()));
  await fam.locator('.tcount').tap(); await p.waitForTimeout(200);
  await p.locator('#tableBar button[title*="seat"]').first().tap(); await p.waitForTimeout(200);
  ok('phone: using the options bar keeps it open', await bar());
  // pan floor with one finger keeps selection
  const cdp = await c.newCDPSession(p);
  const t = (type, x, y) => cdp.send('Input.dispatchTouchEvent', {type, touchPoints: type==='touchEnd'?[]:[{x, y}]});
  await t('touchStart', 380, 560); for (let i=1;i<=8;i++){ await t('touchMove', 380, 560-i*10); await p.waitForTimeout(16);} await t('touchEnd');
  await p.waitForTimeout(200);
  ok('phone: dragging the floor keeps the selection', await bar());
  // second tap on table name still renames
  await fam.locator('.tname').tap(); await p.waitForTimeout(200);
  ok('phone: tap name of selected table starts rename', await p.locator('.tname[contenteditable="true"], input.tname-input, [data-tname][contenteditable]').count() > 0);
  await p.keyboard.press('Escape');
  // drag guest to another table still works
  const src = await p.locator('.label', {hasText:'Lucy Hall'}).boundingBox();
  const dst = await p.locator('.table-wrap', {hasText:'Work'}).locator('.surface').boundingBox();
  let x=src.x+src.width/2, y=src.y+src.height/2; await t('touchStart', x, y);
  for (let i=1;i<=15;i++){ await t('touchMove', x+(dst.x+dst.width/2-x)*i/15, y+(dst.y+dst.height/2-y)*i/15); await p.waitForTimeout(16);} await t('touchEnd');
  await p.waitForTimeout(300);
  ok('phone: finger-drag guest to another table', await p.evaluate(() => store.plan.tables.find(t=>t.name==='Work').seats.some(g=>g&&g.name==='Lucy Hall')));
  ok('phone: no console errors', errs.length === 0); if (errs.length) console.log(errs);
  await c.close();

  // ---------- desktop (mouse) ----------
  const d = await b.newContext({viewport:{width:1400,height:900}}); const q = await d.newPage();
  const derrs = []; q.on('pageerror', e => derrs.push(e.message)); q.on('console', m => { if (m.type()==='error') derrs.push(m.text()); });
  await q.goto(BASE + '/app.html#sample'); await q.waitForTimeout(1200);
  const menuOpen = name => q.locator('.table-wrap.menu-open', {hasText:name}).count().then(n => n > 0);
  const W = q.locator('.table-wrap', {hasText:'Work'});
  await W.locator('.surface').hover(); await q.waitForTimeout(150);
  ok('desktop: hovering the table top shows options', await menuOpen('Work'));
  await q.mouse.move(700, 850); await q.waitForTimeout(700);
  ok('desktop: moving away hides them within a second', !(await menuOpen('Work')));
  await W.locator('.label', {hasText:'Sam Turner'}).hover(); await q.waitForTimeout(200);
  ok('desktop: hovering a guest does not show table options', !(await menuOpen('Work')));
  await W.locator('.surface').click(); await q.waitForTimeout(150);
  ok('desktop: clicking table selects it', await q.locator('.table-wrap.selected', {hasText:'Work'}).count() === 1);
  await W.locator('.label', {hasText:'Sam Turner'}).click(); await q.waitForTimeout(300);
  ok('desktop: clicking guest opens card', await q.locator('#card').isVisible());
  ok('desktop: ...with no table options or selection', !(await menuOpen('Work')) && await q.locator('.table-wrap.selected').count() === 0);
  await q.screenshot({path:OUT+'sel-desk-card.png'});
  await q.keyboard.press('Escape'); await q.mouse.click(700, 850); await q.waitForTimeout(200);
  await W.locator('.surface').click(); await q.waitForTimeout(150);
  await q.mouse.move(1200, 500); await q.waitForTimeout(700);
  ok('desktop: hovering away deselects', await q.locator('.table-wrap.selected').count() === 0);
  await W.locator('.surface').click(); await q.waitForTimeout(150);
  await W.locator('.table-menu input').click(); await q.mouse.move(1200, 500); await q.waitForTimeout(700);
  ok('desktop: stays selected while typing in its seat box', await q.locator('.table-wrap.selected', {hasText:'Work'}).count() === 1);
  await q.locator('.stats').click({ position: { x: 6, y: 6 } }); await q.waitForTimeout(200); // a plain corner, not a button
  ok('desktop: clicking the side panel deselects', await q.locator('.table-wrap.selected').count() === 0);
  await W.locator('.surface').click(); await q.keyboard.press('Escape'); await q.waitForTimeout(150);
  ok('desktop: Escape deselects', await q.locator('.table-wrap.selected').count() === 0);
  await q.locator('.group', {hasText:'Uni Friends'}).locator('.group-head').click({position:{x:240,y:10}}); await q.waitForTimeout(150);
  ok('desktop: clicking a table in the list selects it', await q.locator('.table-wrap.selected', {hasText:'Uni Friends'}).count() === 1);
  await q.locator('.group', {hasText:'Uni Friends'}).locator('.row').first().click(); await q.waitForTimeout(200);
  ok('desktop: clicking a guest in the list opens card, deselects table', await q.locator('#card').isVisible() && await q.locator('.table-wrap.selected').count() === 0);
  await q.keyboard.press('Escape');
  // + seat via the menu, undo
  await W.locator('.surface').click(); const before = await q.evaluate(() => store.plan.tables.find(t=>t.name==='Work').seats.length);
  await W.locator('.table-menu button[title="Add a seat"]').click(); await q.waitForTimeout(150);
  const after = await q.evaluate(() => store.plan.tables.find(t=>t.name==='Work').seats.length);
  await q.click('#undo'); await q.waitForTimeout(150);
  ok('desktop: menu + seat and undo work', after === before+1 && await q.evaluate(() => store.plan.tables.find(t=>t.name==='Work').seats.length) === before);
  // mouse drag guest between tables
  const s2 = await q.locator('.label', {hasText:'Lucy Hall'}).boundingBox(); const d2 = await W.locator('.surface').boundingBox();
  await q.mouse.move(s2.x+s2.width/2, s2.y+s2.height/2); await q.mouse.down(); await q.mouse.move(d2.x+d2.width/2, d2.y+d2.height/2, {steps:15}); await q.mouse.up(); await q.waitForTimeout(300);
  ok('desktop: drag guest to another table', await q.evaluate(() => store.plan.tables.find(t=>t.name==='Work').seats.some(g=>g&&g.name==='Lucy Hall')));
  // drag a table
  const sb = await q.locator('.table-wrap', {hasText:'Neighbours'}).boundingBox();
  const s3 = await q.locator('.table-wrap', {hasText:'Neighbours'}).locator('.surface').boundingBox();
  await q.mouse.move(s3.x+s3.width/2, s3.y+10); await q.mouse.down(); await q.mouse.move(s3.x+s3.width/2+300, s3.y+10, {steps:10}); await q.mouse.up(); await q.waitForTimeout(300);
  const sa = await q.locator('.table-wrap', {hasText:'Neighbours'}).boundingBox();
  ok('desktop: drag a table', Math.abs(sa.x - sb.x) > 50);
  ok('desktop: no console errors', derrs.length === 0); if (derrs.length) console.log(derrs);
  await b.close();
})();
