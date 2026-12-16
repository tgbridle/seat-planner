// The "Coming soon" pills (account menu and Share dialog) stay in one piece:
// never broken over two lines, never in the heading's capitals, and inside
// their box. Checked on a small phone, the usual phone, a phone with large
// text, and desktop.
const { chromium, devices, ok, SCREENS, open } = require('./common');

const screens = [
  ...SCREENS,
  ['small phone', { viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true }],
  ['large text', { ...devices['Pixel 7'] }],
];

// One line, normal letters, inside `box`, and (if asked) on the same line as its label
const pillCheck = (pill, box) => pill.evaluate((p, boxSel) => {
  const rects = p.getClientRects();
  const r = p.getBoundingClientRect();
  const b = p.closest(boxSel).getBoundingClientRect();
  const s = getComputedStyle(p);
  return {
    oneLine: rects.length === 1 && r.height < parseFloat(s.fontSize) * 2.2,
    plain: s.textTransform === 'none',
    inside: r.left >= b.left && r.right <= b.right + 0.5,
    onScreen: b.left >= 0 && b.right <= innerWidth,
    besideLabel: Math.abs(r.top + r.height / 2 - (p.parentElement.getClientRects()[0].top + p.parentElement.getClientRects()[0].height / 2)) < 6,
  };
}, box);

(async () => {
  const browser = await chromium.launch();
  for (const [screen, options] of screens) {
    const { context, page, errors } = await open(browser, options);
    if (screen === 'large text') await page.evaluate(() => { document.documentElement.style.fontSize = '130%'; });

    await page.click('#accountBtn');
    await page.waitForTimeout(250);
    const menu = await pillCheck(page.locator('#accountMenu .soon'), '#accountMenu');
    ok(menu.oneLine && menu.plain, `${screen}: account menu's "Coming soon" stays on one line`);
    ok(menu.inside && menu.onScreen, `${screen}: account menu and its pill fit on the screen`);
    if (screen !== 'large text') ok(menu.besideLabel, `${screen}: the pill sits beside "Sign in to save online"`);
    await page.click('#accountBtn');
    await page.waitForTimeout(200);

    await page.click('#shareBtn');
    await page.waitForTimeout(400);
    const share = await pillCheck(page.locator('#dialog .soon'), '.dialog-section');
    ok(share.oneLine && share.plain, `${screen}: Share dialog's "Coming soon" stays on one line, not in capitals`);
    ok(share.inside, `${screen}: Share dialog's pill fits in the dialog`);
    if (screen !== 'large text' && screen !== 'small phone') ok(share.besideLabel, `${screen}: the pill sits beside "People who can edit"`);
    await page.screenshot({ path: `${__dirname}/output/coming-soon-${screen.replace(' ', '-')}.png` });

    ok(errors.length === 0, `${screen}: no console errors${errors.length ? ': ' + errors.join('; ') : ''}`);
    await context.close();
  }
  await browser.close();
})();
