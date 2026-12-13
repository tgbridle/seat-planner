// Before-and-after screenshots, to prove that a change which shouldn't alter
// how anything looks (such as tidying the code) really didn't.
//   node tests/screens.js save      before the change: takes the "before" set
//   node tests/screens.js compare   after it: takes them again and compares
// Pictures go in tests/output/screens (not saved to git): before/, after/,
// and diff/ with any changed pixels in red. Compare on the same computer the
// "before" set was taken on: fonts and settings differ between machines.
// Not run by tests/run.js.
const fs = require('fs');
const path = require('path');
const { chromium, SCREENS, serve } = require('./common');

const OUT = path.join(__dirname, 'output', 'screens');
const PORT = 8093; // the same every time, as it shows in share links
// No movement, so each picture is the same every time
const STILL = '*, *::before, *::after { transition: none !important; animation: none !important; caret-color: transparent !important; }';

// Each scene: how to get there from the sample wedding (or `hash`).
// tap: a finger on phones, the mouse on desktop.
const SCENES = [
  { name: 'plan' },
  { name: 'guest-list', only: 'mobile', run: async ({ tap }) => tap('#listTab') },
  { name: 'table-selected', run: async ({ page, tap, isPhone }) => tap(page.locator('.table-wrap', { hasText: 'Work' }).locator(isPhone ? '.tcount' : '.surface')) },
  { name: 'guest-card', run: async ({ page, tap }) => tap(page.locator('.label', { hasText: 'Grace' })) },
  { name: 'add-guest', run: async ({ page, tap }) => { await tap(page.locator('.table-wrap', { hasText: 'Work' }).locator('.add-pill')); await page.keyboard.type('cla'); } },
  { name: 'end-seats', run: async ({ page }) => page.evaluate(() => {
    const top = store.plan.tables.find(t => t.name === 'Top Table').id;
    const id = n => allGuests(store.plan).find(g => g.name === n).id;
    moveGuest(id('Uncle Frank'), { tableId: top, end: 'left' });
    moveGuest(id('Ava Thompson'), { tableId: top, end: 'right' });
    viewport.fit();
  }) },
  { name: 'zoomed-in', run: async ({ tap }) => { await tap('#zoomIn'); await tap('#zoomIn'); } },
  { name: 'conflicts', run: async ({ tap, isPhone }) => { if (isPhone) await tap('#listTab'); await tap('#conflictsBtn'); } },
  { name: 'full-guest-list', run: async ({ tap, isPhone }) => { if (isPhone) await tap('#listTab'); await tap('#guestListBtn'); } },
  { name: 'import-paste', run: async ({ tap, isPhone }) => { if (isPhone) await tap('#listTab'); await tap('#importBtn'); } },
  { name: 'import-found', run: async ({ page, tap, isPhone }) => {
    if (isPhone) await tap('#listTab');
    await tap('#importBtn');
    await page.locator('.paste-box').fill('Family\nAnn Lee\nBob Lee\n\nWork\nCal Day\nDee Fox - vegetarian');
    await tap(page.locator('#dialog button', { hasText: 'Continue' }));
  } },
  { name: 'share', run: async ({ page, tap }) => { await tap('#shareBtn'); await page.waitForFunction(() => document.querySelector('#dialog input').value.includes('#share=')); } },
  { name: 'events-menu', run: async ({ tap }) => tap('#eventSwitch') },
  { name: 'account-menu', run: async ({ tap }) => tap('#accountBtn') },
  { name: 'add-tables', run: async ({ tap }) => tap('#chooseShape') },
  { name: 'select-mode', run: async ({ page, tap, isPhone }) => {
    if (isPhone) await tap('#listTab');
    await tap(page.locator('.list-tools button', { hasText: 'Select' }));
    await tap(page.locator('.list-tools button', { hasText: 'Select all' }));
  } },
  { name: 'welcome', hash: '' },
  { name: 'shared-view', run: async ({ page }) => {
    const link = await page.evaluate(() => createShareLink(store.plan));
    await page.goto(link);
    await page.waitForSelector('body.ready');
  } },
];

// Stops anything moving, loads every font weight now (a weight fetched later,
// when first used, nudges the layout), and clears the opening message.
async function settle(page) {
  await page.addStyleTag({ content: STILL });
  await page.evaluate(async () => {
    const faces = ['400 16px Inter', '500 16px Inter', '600 16px Inter', '500 16px "Cormorant Garamond"',
      '600 16px "Cormorant Garamond"', 'italic 500 16px "Cormorant Garamond"'];
    await Promise.all(faces.map(f => document.fonts.load(f)));
    await document.fonts.ready;
    hideToast();
  });
  await page.waitForTimeout(200);
}

// Every picture to take: { file, screen, options, scene }
const PICTURES = SCREENS.flatMap(([screen, options]) => SCENES
  .filter(scene => !scene.only || scene.only === screen)
  .map(scene => ({ file: `${screen}-${scene.name}.png`, screen, options, scene })));

async function take(browser, base, dir, { file, screen, options, scene }) {
  const isPhone = screen === 'mobile';
  // bypassCSP: the app's security policy would block the STILL style.
  // A whole-number pixel ratio (the Pixel 7's is 2.625, which smooths text
  // a little differently each time); the layout is the same.
  const context = await browser.newContext({ ...options, bypassCSP: true, ...(isPhone && { deviceScaleFactor: 2 }) });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(`${base}/app.html${scene.hash ?? '#sample'}`);
  await page.waitForSelector('body.ready');
  await settle(page);
  const tap = async target => {
    const node = typeof target === 'string' ? page.locator(target) : target;
    if (isPhone) await node.tap(); else await node.click();
    await page.waitForTimeout(150);
  };
  if (scene.run) await scene.run({ page, tap, isPhone });
  if (scene.name === 'shared-view') await settle(page);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(dir, file) });
  if (errors.length) console.log(`  ${file}: page errors: ${errors.join('; ')}`);
  await context.close();
}

// Compares two pictures pixel by pixel in the browser. Returns how many
// pixels differ, and a copy of `after` with those pixels in red.
async function compare(page, beforeFile, afterFile) {
  const url = file => 'data:image/png;base64,' + fs.readFileSync(file).toString('base64');
  return page.evaluate(async ([a, b]) => {
    const load = src => new Promise(done => { const img = new Image(); img.onload = () => done(img); img.src = src; });
    const [before, after] = await Promise.all([load(a), load(b)]);
    if (before.width !== after.width || before.height !== after.height) return { changed: -1 };
    const pixels = img => {
      const c = new OffscreenCanvas(img.width, img.height);
      const x = c.getContext('2d');
      x.drawImage(img, 0, 0);
      return x.getImageData(0, 0, img.width, img.height);
    };
    const p = pixels(before), q = pixels(after);
    let changed = 0;
    for (let i = 0; i < p.data.length; i += 4) {
      if (p.data[i] !== q.data[i] || p.data[i + 1] !== q.data[i + 1] || p.data[i + 2] !== q.data[i + 2]) {
        changed++;
        q.data.set([255, 0, 0, 255], i);
      }
    }
    if (!changed) return { changed };
    const c = new OffscreenCanvas(after.width, after.height);
    c.getContext('2d').putImageData(q, 0, 0);
    const blob = await c.convertToBlob();
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return { changed, total: p.data.length / 4, diff: btoa(binary) };
  }, [url(beforeFile), url(afterFile)]);
}

(async () => {
  const mode = process.argv[2];
  if (!['save', 'compare'].includes(mode)) { console.log('Use: node tests/screens.js save   (or compare)'); process.exit(1); }
  const before = path.join(OUT, 'before'), after = path.join(OUT, 'after'), diffs = path.join(OUT, 'diff');
  if (mode === 'compare' && !fs.existsSync(before)) { console.log('No "before" pictures yet: run  node tests/screens.js save  first.'); process.exit(1); }

  const { server, base } = await serve(undefined, PORT);
  // Drawn the same way every time, as far as possible: no graphics card,
  // one drawing thread, fixed font smoothing
  const browser = await chromium.launch({
    args: ['--disable-gpu', '--num-raster-threads=1', '--font-render-hinting=none', '--disable-lcd-text', '--force-color-profile=srgb', '--disable-partial-raster'],
  });
  const dir = mode === 'save' ? before : after;
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  for (const picture of PICTURES) await take(browser, base, dir, picture);

  if (mode === 'save') {
    console.log(`Saved ${PICTURES.length} "before" pictures in tests/output/screens/before.`);
  } else {
    fs.rmSync(diffs, { recursive: true, force: true });
    fs.mkdirSync(diffs, { recursive: true });
    const page = await (await browser.newContext()).newPage();
    let problems = 0;
    for (const picture of PICTURES) {
      const { file } = picture;
      const name = file.replace('.png', '');
      if (!fs.existsSync(path.join(before, file))) { console.log(`NEW     ${name} (no "before" picture)`); continue; }
      // Text very occasionally draws a little differently; a real change
      // shows every time, so a picture that differs is taken twice more.
      let result = await compare(page, path.join(before, file), path.join(after, file));
      for (let retry = 0; retry < 2 && result.changed !== 0; retry++) {
        await take(browser, base, dir, picture);
        result = await compare(page, path.join(before, file), path.join(after, file));
      }
      const { changed, total, diff } = result;
      if (changed === 0) { console.log(`SAME    ${name}`); continue; }
      problems++;
      if (changed < 0) { console.log(`CHANGED ${name}: a different size`); continue; }
      fs.writeFileSync(path.join(diffs, file), Buffer.from(diff, 'base64'));
      console.log(`CHANGED ${name}: ${changed} pixels (${(100 * changed / total).toFixed(2)}%), see tests/output/screens/diff/${file}`);
    }
    console.log(problems ? `\n${problems} of ${PICTURES.length} pictures changed.` : `\nAll ${PICTURES.length} pictures are the same.`);
    process.exitCode = problems ? 1 : 0;
  }
  await browser.close();
  server.close();
})();
