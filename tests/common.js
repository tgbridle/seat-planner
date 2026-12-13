// Shared bits for the browser tests. Each test prints "PASS ..." or
// "FAIL ..." lines; run.js runs them all and adds them up.
const fs = require('fs');
const http = require('http');
const path = require('path');
const { chromium, devices } = require('playwright');

const BASE = process.env.BASE_URL || 'http://localhost:8080';
const ok = (pass, message) => console.log((pass ? 'PASS ' : 'FAIL ') + message);

// The two screens every change is checked on
const SCREENS = [
  ['mobile', { ...devices['Pixel 7'] }],
  ['desktop', { viewport: { width: 1400, height: 900 } }],
];

// Opens the app (the sample wedding by default) and collects console errors.
async function open(browser, options, hash = '#sample') {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`${BASE}/app.html${hash}`);
  await page.waitForSelector('body.ready');
  await page.waitForTimeout(500);
  return { context, page, errors };
}

// Drags from one point to another: a finger on phones, the mouse on desktop.
async function drag(page, context, isPhone, [sx, sy], [dx, dy]) {
  if (isPhone) {
    const cdp = await context.newCDPSession(page);
    const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    await touch('touchStart', sx, sy);
    for (let i = 1; i <= 15; i++) { await touch('touchMove', sx + (dx - sx) * i / 15, sy + (dy - sy) * i / 15); await page.waitForTimeout(16); }
    await touch('touchEnd');
  } else {
    await page.mouse.move(sx, sy); await page.mouse.down();
    await page.mouse.move(dx, dy, { steps: 15 }); await page.mouse.up();
  }
  await page.waitForTimeout(400);
}

const centre = box => [box.x + box.width / 2, box.y + box.height / 2];

// A tiny local web server for the app (or another copy of it, in `root`),
// on `port` (any free one by default). Resolves to { server, base } where
// base is its address.
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };
function serve(root = ROOT, port = 0) {
  const server = http.createServer((req, res) => {
    const file = path.join(root, decodeURIComponent(req.url.split('?')[0]));
    if (!file.startsWith(root)) { res.writeHead(403); res.end(); return; }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
      res.end(data);
    });
  });
  return new Promise(resolve => server.listen(port, () => resolve({ server, base: `http://localhost:${server.address().port}` })));
}

module.exports = { chromium, devices, BASE, ok, SCREENS, open, drag, centre, serve, ROOT };
