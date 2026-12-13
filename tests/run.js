// Runs every browser test against this folder's app, on a phone-sized and
// a desktop screen:   node tests/run.js          (all of them)
//                     node tests/run.js import   (only files matching "import")
// Needs Playwright (npm install, then npx playwright install chromium).
// Screenshots the tests take go in tests/output (not saved to git).
const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };

// A tiny local web server for the app, on a free port
const server = http.createServer((req, res) => {
  const file = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]));
  if (!file.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
});

server.listen(0, async () => {
  const base = `http://localhost:${server.address().port}`;
  fs.mkdirSync(path.join(__dirname, 'output'), { recursive: true });
  const only = process.argv[2] || '';
  const files = fs.readdirSync(__dirname).filter(f => f.endsWith('.test.js') && f.includes(only)).sort();
  let passed = 0;
  const failed = [];
  for (const file of files) {
    const start = Date.now();
    const before = new Set(fs.readdirSync(ROOT));
    const { code, out } = await new Promise(resolve => {
      const child = spawn(process.execPath, [path.join(__dirname, file)], { env: { ...process.env, BASE_URL: base } });
      let out = '';
      child.stdout.on('data', d => { out += d; });
      child.stderr.on('data', d => { out += d; });
      child.on('close', code => resolve({ code, out }));
    });
    const lines = out.split('\n');
    const pass = lines.filter(l => l.startsWith('PASS')).length;
    const fails = lines.filter(l => l.startsWith('FAIL'));
    // Screenshots and other files belong in tests/output, not the project folder
    const stray = fs.readdirSync(ROOT).filter(f => !before.has(f));
    if (stray.length) fails.push(`FAIL left files in the project folder (save them in tests/output): ${stray.join(', ')}`);
    passed += pass;
    const crashed = code !== 0 && !fails.length;
    console.log(`${fails.length || crashed ? '✗' : '✓'} ${file}: ${pass} passed${fails.length ? `, ${fails.length} failed` : ''}${crashed ? ', crashed' : ''} (${((Date.now() - start) / 1000).toFixed(0)}s)`);
    for (const f of fails) { console.log('    ' + f); failed.push(`${file}: ${f}`); }
    if (crashed) { console.log(out.trim().split('\n').slice(-8).map(l => '    ' + l).join('\n')); failed.push(`${file}: crashed`); }
  }
  console.log(`\n${passed} checks passed, ${failed.length} failed, in ${files.length} test files.`);
  server.close();
  process.exit(failed.length ? 1 : 0);
});
