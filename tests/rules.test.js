// The app's own rules, run inside the page: moving seats round a
// rectangle, and reading pasted guest lists.
const { chromium, ok, open } = require('./common');
(async () => {
  const browser = await chromium.launch();
  const { context, page, errors } = await open(browser, { viewport: { width: 1200, height: 800 } }, '');

  // Seats as letters: "ABCD/EFG" is the top row, then the bottom row
  // (both left to right), with [x] for someone at an end.
  const moves = [
    ['ABCDEFGX', 'R', 7, { row: 'top', k: 1 }, 'AXBC/EFGD', 'from the right end into the top row between A and B'],
    ['ABCDEFGX', 'R', 7, { row: 'bottom', k: 1 }, 'ABCD/EXFG', 'from the right end into the bottom row between E and F'],
    ['ABCDEFGX', 'R', 7, { seat: 5 }, 'ABCD/EFXG', 'from the right end onto F'],
    ['ABCDEFGX', 'R', 7, { row: 'top', k: 4 }, 'ABCX/EFGD', 'from the right end to the far right of the top row'],
    ['XABCDEFG', 'L', 0, { row: 'top', k: 2 }, 'ABXC/EFGD', 'from the left end into the top row between B and C'],
    ['ABCDEFGH', '', 0, { row: 'top', k: 3 }, 'BCAD/EFGH', 'along the top row, between C and D'],
    ['ABCDEFGH', '', 3, { row: 'bottom', k: 4 }, 'ABCH/EFGD', 'top right to the bottom right'],
    ['ABCDEFGH', '', 5, { end: 'left' }, '[F]ABCD/EGH', 'onto the left end'],
    ['ABCDEFGX', 'R', 1, { seat: 7 }, 'AXCD/EFG[B]', 'onto the person at the end: they swap'],
  ];
  const got = await page.evaluate(moves => moves.map(([letters, end, i, dest]) => {
    const t = { shape: 'rect', seats: letters.split('').map(c => ({ id: c, name: c })) };
    if (end) t.ends = { left: end === 'L', right: end === 'R' };
    moveSeat(t, i, dest);
    const [s, e] = sideRange(t), top = Math.ceil((e - s) / 2), n = x => x.id;
    return (t.ends && t.ends.left ? `[${n(t.seats[0])}]` : '') + t.seats.slice(s, s + top).map(n).join('') + '/'
      + t.seats.slice(s + top, e).map(n).join('') + (t.ends && t.ends.right ? `[${n(t.seats.at(-1))}]` : '');
  }), moves);
  moves.forEach(([before, , , , want, what], i) => ok(got[i] === want, `moving a seat ${what}: ${before} -> ${got[i]} (want ${want})`));

  const lists = [
    ['Family\nMum\nDad\n\nUni friends:\nSarah Jones\nTom Reid', { Family: 2, 'Uni friends': 2 }, 'headings above groups'],
    ['Sarah Jones - Uni\nTom Reid - Uni\nMum - Family', { Uni: 2, Family: 1 }, '"Name - Group"'],
    ['Sarah Jones (Uni)\nTom Reid (Uni)\nKate (vegan)', { Uni: 2, '': 1 }, '"Name (Group)", with a note'],
    ['Uni: Sarah, Tom, Priya\nFamily: Mum, Dad', { Uni: 3, Family: 2 }, '"Group: a, b, c"'],
    ['Uni mates\tSarah Jones\nUni mates\tTom Reid\nFamily\tMum\nFamily\tDad\nFamily\tGran', { 'Uni mates': 2, Family: 3 }, 'two columns, group first, no headings'],
    ['Name\tCategory\nSarah Jones\tUni\nTom Reid\tUni\nMum\tFamily', { Uni: 2, Family: 1 }, 'two columns with headings'],
    ['Sarah Jones\tYes\nTom Reid\tYes\nMum\tNo\nDad\tYes\nGran\tYes', { '': 5 }, 'an RSVP column is not a group'],
  ];
  const read = await page.evaluate(lists => lists.map(([text]) => {
    const r = text.includes('\t') ? analyzeRows(rowsFromText(text)) : parseList(text);
    const groups = {};
    for (const g of r.guests) groups[g.groupLabel || ''] = (groups[g.groupLabel || ''] || 0) + 1;
    return groups;
  }), lists);
  lists.forEach(([, want, what], i) => ok(JSON.stringify(read[i]) === JSON.stringify(want), `reading a pasted list: ${what} ${JSON.stringify(read[i])}`));

  ok(!errors.length, `no console errors ${errors.join(' | ')}`);
  await context.close();
  await browser.close();
})();
