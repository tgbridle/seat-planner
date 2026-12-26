// The "Ask for a change" box, on a phone and a desktop. The server's answer
// is faked here (no Claude, no cost): this checks the box, the preview,
// "Do it", Undo, and what happens when something goes wrong. What Claude
// actually answers is checked separately by worker/eval/run.js.
const { chromium } = require('playwright');
const { open, ok, SCREENS } = require('./common');
const OUT = require('path').join(__dirname, 'output') + '/';

const ASK = 'http://localhost:8787/ask';

// Answers every request with `answer` (or fails with `status`), and keeps
// what the app sent.
async function fakeServer(page, answer, status = 200) {
  const sent = [];
  await page.route(ASK, route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    sent.push(JSON.parse(route.request().postData()));
    return route.fulfill({ status, headers: { ...cors, 'Content-Type': 'application/json' }, body: JSON.stringify(answer) });
  });
  return sent;
}
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type' };

const counts = page => page.evaluate(() => ({
  tables: store.plan.tables.length,
  unseated: store.plan.unseated.length,
  sizes: store.plan.tables.map(t => t.seats.filter(Boolean).length),
}));

(async () => {
  const browser = await chromium.launch();
  for (const [name, options] of SCREENS) {
    const phone = name === 'mobile';
    const { context, page, errors } = await open(browser, options);
    if (phone) { await page.locator('#listTab').tap(); await page.waitForTimeout(200); }
    const click = loc => (phone ? loc.tap() : loc.click());

    const button = page.locator('#askBtn');
    ok(await button.isVisible(), `${name}: "Ask for a change" shows in the guest list panel`);
    const box = await button.boundingBox();
    ok(box.height >= 36, `${name}: ...and is big enough to tap`);

    // Split evenly, as Claude would answer it
    const sent = await fakeServer(page, { reply: "I'll share everyone out evenly.", actions: [{ type: 'split_evenly', tables: [], include_unseated: true }], cannot: [] });
    await click(button); await page.waitForTimeout(200);
    const input = page.locator('.ask-input');
    ok(await input.isVisible() && await page.evaluate(() => document.activeElement.classList.contains('ask-input')), `${name}: the box opens with the cursor in it`);
    ok(await page.locator('.ask-privacy').isVisible(), `${name}: it says what is sent to Claude`);
    await click(page.locator('.ask-examples .chip', { hasText: 'Split all guests' }));
    ok(await input.inputValue() === 'Split all guests evenly across the tables', `${name}: an example fills in the box`);
    const before = await counts(page);
    await page.keyboard.press('Enter');
    await page.locator('.ask-steps').waitFor();
    ok(sent.length === 1 && sent[0].request === 'Split all guests evenly across the tables' && /T1 "Top Table"/.test(sent[0].plan), `${name}: Enter sends the request with the plan`);
    ok(/Share 36 guests evenly across all 5 tables/.test(await page.locator('.ask-steps').textContent()), `${name}: the preview says what will change`);
    ok(JSON.stringify(await counts(page)) === JSON.stringify(before), `${name}: ...and nothing has changed yet`);
    await page.screenshot({ path: OUT + `ask-preview-${name}.png` });
    await click(page.locator('.dialog-foot .btn.primary', { hasText: 'Do it' })); await page.waitForTimeout(300);
    const after = await counts(page);
    ok(after.unseated === 0 && Math.max(...after.sizes) - Math.min(...after.sizes) <= 1, `${name}: "Do it" shares everyone out evenly`);
    ok(/Done/.test(await page.locator('#toast').textContent()), `${name}: ...and says it's done, with Undo`);
    await page.evaluate(() => store.undo()); await page.waitForTimeout(200);
    ok(JSON.stringify(await counts(page)) === JSON.stringify(before), `${name}: one Undo puts everything back`);

    // Something it can't do, plus an answer naming a guest who doesn't exist
    await page.unroute(ASK);
    await fakeServer(page, { reply: '', actions: [{ type: 'move_guests', guests: ['G999'], table: 'T1' }], cannot: ["I can't move tables around the floor plan yet."] });
    await click(button); await page.waitForTimeout(200);
    await input.fill('Move the top table nearer the door');
    await click(page.locator('.dialog-foot .btn.primary', { hasText: 'Ask' }));
    await page.locator('.ask-cannot').waitFor();
    const notes = await page.locator('.ask-cannot').textContent();
    ok(/can't move tables/.test(notes) && /didn't match your plan/.test(notes), `${name}: what it can't do is explained, and nonsense is left out`);
    ok(await page.locator('.dialog-foot .btn', { hasText: 'Do it' }).count() === 0, `${name}: ...with no "Do it" when there's nothing to do`);
    await click(page.locator('.dialog-foot .btn', { hasText: 'Back' })); await page.waitForTimeout(200);
    ok(await input.inputValue() === 'Move the top table nearer the door', `${name}: Back keeps what was typed`);

    // "Sam" could be Sam Turner or Samuel Okafor: the app asks, even though
    // Claude's answer picked one
    const sam = await page.evaluate(() => {
      const id = allGuests(store.plan).find(g => g.name === 'Sam Turner').id;
      return [...askContext(store.plan).refs.guests].find(([, v]) => v === id)[0];
    });
    await page.unroute(ASK);
    await fakeServer(page, { reply: "I'll move Sam.", actions: [{ type: 'move_guests', guests: [sam], table: 'T5' }], cannot: [] });
    await input.fill('Move Sam to the Neighbours table');
    await click(page.locator('.dialog-foot .btn.primary', { hasText: 'Ask' }));
    await page.locator('.ask-cannot').waitFor();
    ok(/“Sam” could be Samuel Okafor or Sam Turner/.test(await page.locator('.ask-cannot').textContent()), `${name}: a name that could be two guests asks which one`);
    ok(await page.locator('.dialog-foot .btn', { hasText: 'Do it' }).count() === 0, `${name}: ...and moves no one`);
    ok(!(await page.locator('.dialog-body.ask').textContent()).includes("I'll move Sam"), `${name}: ...without showing Claude's sentence about moving Sam`);
    await click(page.locator('.dialog-foot .btn', { hasText: 'Back' })); await page.waitForTimeout(200);

    // The server is busy, then down
    await page.unroute(ASK);
    await fakeServer(page, { error: 'busy' }, 429);
    await click(page.locator('.dialog-foot .btn.primary', { hasText: 'Ask' })); await page.waitForTimeout(500);
    ok(/wait a minute/.test(await page.locator('#toast').textContent()) && await input.isVisible() && await input.isEnabled(), `${name}: too many requests: a message, and the box stays open to try again`);
    await page.unroute(ASK);
    await page.route(ASK, route => route.abort());
    await click(page.locator('.dialog-foot .btn.primary', { hasText: 'Ask' })); await page.waitForTimeout(500);
    ok(/couldn't connect/.test(await page.locator('#toast').textContent()), `${name}: no connection: a message saying so`);
    await click(page.locator('.dialog-foot .btn', { hasText: 'Cancel' })); await page.waitForTimeout(200);

    const realErrors = errors.filter(e => !/Failed to load resource|ERR_FAILED|429/.test(e));
    ok(realErrors.length === 0, `${name}: no console errors`); if (realErrors.length) console.log(realErrors);
    await context.close();
  }

  // A shared, view-only plan has no Ask box
  {
    const { context, page } = await open(browser, SCREENS[1][1]);
    const link = await page.evaluate(async () => await createShareLink(store.plan));
    await page.goto(link); await page.waitForSelector('body.ready'); await page.waitForTimeout(300);
    ok(!(await page.locator('#askBtn').isVisible()), 'shared view: no Ask box');
    await context.close();
  }
  await browser.close();
})();
