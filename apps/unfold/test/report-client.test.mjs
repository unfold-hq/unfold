import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';

globalThis.location ??= new URL('https://unfold.test/#now');
const { buffers, clearBuffers, consoleLimit, holdSingleLines, inlineSvgPaint, neededInCopy, privateRegions, rememberConsole, rememberRequest, rememberRoute, requestLimit, trailLimit } = await import('../public/core/report-capture.js');
const { arrowHead, markAround, markFrom, numberSpot, numberedMarks, spanned, strokeBounds, strokeFrom, targetAt, targetOf, touchedBy, enclosedBy, crossedBy, sidesOf } = await import('../public/core/annotate.js');
const { hasMarkLines, withMarkLines, withoutEmptyMarkLines } = await import('../public/core/mark-lines.js');

const publicDir = new URL('../public/', import.meta.url);

async function sources(directory = publicDir, prefix = '') {
  const found = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.name === 'vendor') continue;
    const path = join(prefix, entry.name);
    if (entry.isDirectory()) found.push(...await sources(new URL(`${entry.name}/`, directory), path));
    else if (entry.name.endsWith('.js')) found.push(path);
  }
  return found;
}

test('every component that renders code, logs, diffs or tracker and pull-request text marks it data-private, so the screenshot blurs it (markdown code blocks sit in a marked container)', async () => {
  const missing = [];
  for (const path of await sources()) {
    if (path === join('views', 'design.js') || path === join('core', 'markdown.js')) continue;
    const text = await readFile(new URL(path, publicDir), 'utf8');
    for (const match of text.matchAll(/<pre(?=[\s>])[^>]*>/g)) if (!match[0].includes('data-private')) missing.push(`${path}: ${match[0].slice(0, 60)}`);
    for (const match of text.matchAll(/\$\{markdown\(/g)) {
      const before = text.slice(0, match.index);
      const opening = before.slice(before.lastIndexOf('<div'));
      if (!opening.startsWith('<div') || !opening.slice(0, opening.indexOf('>') + 1).includes('data-private')) missing.push(`${path}: markdown() at ${before.split('\n').length}`);
    }
    for (const match of text.matchAll(/<(?:div|details) class="diff-(?:view|file)"[^>]*>/g)) if (!match[0].includes('data-private')) missing.push(`${path}: ${match[0]}`);
  }
  assert.deepEqual(missing, []);
});

function fakeStyle(initial = {}) {
  const values = new Map(Object.entries(initial).map(([name, value]) => [name, [value, '']]));
  return {
    values,
    getPropertyValue: name => values.get(name)?.[0] ?? '',
    getPropertyPriority: name => values.get(name)?.[1] ?? '',
    setProperty: (name, value, priority = '') => values.set(name, [value, priority]),
    removeProperty: name => values.delete(name),
  };
}

test('a shape inside an svg carries its stylesheet paint into the copy, and every inline style is put back afterwards', () => {
  const ring = { style: fakeStyle({ stroke: 'red' }), painted: { fill: 'none', stroke: 'rgb(0, 128, 0)', 'stroke-width': '12px' } };
  const label = { style: fakeStyle({ fill: 'rgb(1, 2, 3)' }), painted: { fill: 'rgb(1, 2, 3)' } };
  const root = { querySelectorAll: selector => (assert.equal(selector, 'svg *'), [ring, label]) };
  const restore = inlineSvgPaint(root, element => fakeStyle(element.painted));
  assert.deepEqual(Object.fromEntries(ring.style.values), { stroke: ['rgb(0, 128, 0)', 'important'], fill: ['none', 'important'], 'stroke-width': ['12px', 'important'] });
  assert.deepEqual(Object.fromEntries(label.style.values), { fill: ['rgb(1, 2, 3)', ''] });
  restore();
  assert.deepEqual(Object.fromEntries(ring.style.values), { stroke: ['red', ''] });
  assert.deepEqual(Object.fromEntries(label.style.values), { fill: ['rgb(1, 2, 3)', ''] });
});

function boxed(tagName, [left, top, width, height], display, children = []) {
  const element = {
    tagName, display, children, parentElement: null, parentNode: null, getBoundingClientRect: () => ({ left, top, width, height, right: left + width, bottom: top + height }),
    querySelectorAll: () => children.flatMap(child => [child, ...child.querySelectorAll('*')]),
  };
  for (const child of children) child.parentElement = child.parentNode = element;
  return element;
}

test('the copy leaves out what is not rendered and empties what is out of sight, but keeps the size and the text that hold the visible page together', () => {
  const words = { name: 'text' };
  const seen = boxed('P', [0, 10, 300, 20], 'block');
  const choice = boxed('OPTION', [0, 0, 0, 0], 'block');
  const select = boxed('SELECT', [0, 40, 100, 30], 'inline-block', [choice]);
  const hidden = boxed('SVG', [0, 0, 0, 0], 'none');
  const inner = boxed('SPAN', [0, 905, 50, 20], 'inline');
  const below = boxed('SECTION', [0, 900, 300, 200], 'block', [inner]);
  const scrolledPastLink = boxed('A', [0, -40, 50, 20], 'inline');
  const paragraph = boxed('P', [0, -60, 300, 90], 'block', [scrolledPastLink]);
  const menu = boxed('DIV', [10, 700, 80, 40], 'block');
  const rowBelow = boxed('DIV', [0, 820, 300, 20], 'block', [menu]);
  const root = boxed('BODY', [0, 0, 400, 2000], 'block', [paragraph, seen, select, hidden, below, rowBelow]);
  const needed = neededInCopy(root, { width: 400, height: 800 }, element => element.display);
  assert.deepEqual([paragraph, seen, select, below, rowBelow].map(needed), [true, true, true, true, true], 'every box on the page keeps its place');
  assert.equal(needed(hidden), false);
  assert.equal(needed(inner), false, 'nothing inside a box below the screen is copied');
  assert.equal(needed({ ...words, parentNode: below }), false);
  assert.equal(needed({ ...words, parentNode: scrolledPastLink }), true, 'the text of an inline element gives it its size');
  assert.equal(needed(choice), true, 'a select keeps the option it shows');
  assert.equal(needed(menu), true, 'an element on screen is copied although its parent is not');
});

test('a row of buttons that stands on one line keeps that line in the copy, and one that already wraps keeps wrapping', () => {
  const row = (style, ...boxes) => ({ ...boxed('DIV', [0, 0, 300, 40], 'flex', boxes.map(box => boxed('BUTTON', box, 'flex'))), computed: { display: 'flex', flexWrap: 'wrap', flexDirection: 'row', ...style }, style: fakeStyle() });
  const single = row({}, [0, 0, 100, 40], [110, 4, 100, 32]);
  const wrapped = row({}, [0, 0, 200, 40], [0, 48, 200, 40]);
  const column = row({ flexDirection: 'column' }, [0, 0, 100, 40], [110, 0, 100, 40]);
  const restore = holdSingleLines({ querySelectorAll: () => [single, wrapped, column] }, element => element.computed);
  assert.deepEqual([single, wrapped, column].map(({ style }) => Object.fromEntries(style.values)), [{ 'flex-wrap': ['nowrap', 'important'] }, {}, {}]);
  restore();
  assert.deepEqual(Object.fromEntries(single.style.values), {});
});

test('a private region the person cannot see, such as one inside a closed fold, is not marked as hidden on the screenshot', () => {
  const box = (top, height = 20) => ({ left: 10, top, width: 100, height, bottom: top + height });
  const region = (rect, { visible = true, nested = false } = {}) => ({ getBoundingClientRect: () => rect, checkVisibility: () => visible, parentElement: { closest: () => (nested ? {} : null) } });
  const shown = region(box(40));
  const folded = region(box(80), { visible: false });
  const inside = region(box(45, 5), { nested: true });
  const below = region(box(900));
  const dialog = region(box(60));
  const legacy = { ...region(box(120)), checkVisibility: undefined };
  const root = { querySelectorAll: () => [shown, folded, inside, below, dialog, legacy] };
  assert.deepEqual(privateRegions(root, { exclude: { contains: element => element === dialog }, height: 800 }), [{ x: 10, y: 40, w: 100, h: 20 }, { x: 10, y: 120, w: 100, h: 20 }]);
});

test('every request is kept without its query string, header or body, and only the last fifty stay', () => {
  clearBuffers();
  rememberRequest({ method: 'post', url: '/api/work?token=secret#x', status: 500, durationMs: 12.6, at: Date.parse('2026-10-11T10:00:00Z') });
  assert.deepEqual(buffers(Date.parse('2026-10-11T10:00:01Z')).requests, [{ method: 'POST', path: '/api/work', status: 500, durationMs: 13, at: '2026-10-11T10:00:00.000Z' }]);
  for (let index = 0; index < requestLimit + 5; index++) rememberRequest({ url: `/api/item/${index}` });
  assert.equal(buffers().requests.length, requestLimit);
  assert.equal(buffers().requests.at(-1).path, `/api/item/${requestLimit + 4}`);
});

test('console entries name objects by type instead of serialising them, and older than ten minutes are left out', () => {
  clearBuffers();
  const now = Date.parse('2026-10-11T10:30:00Z');
  rememberConsole({ level: 'error', args: ['Saving failed', { password: 'p' }, [1, 2], new TypeError('x is undefined')], at: now - 1000 });
  rememberConsole({ level: 'warn', message: 'old', source: 'https://unfold.test/app.js?v=3', line: 9, at: now - 11 * 60_000 });
  const kept = buffers(now).console;
  assert.deepEqual(kept, [{ level: 'error', message: 'Saving failed [Object] [array of 2] TypeError: x is undefined', at: '2026-10-11T10:29:59.000Z' }]);
  assert(!JSON.stringify(kept).includes('password'));
  for (let index = 0; index < consoleLimit + 3; index++) rememberConsole({ level: 'error', message: `e${index}`, at: now });
  assert.equal(buffers(now).console.length, consoleLimit);
});

test('a drag becomes a box, arrow or blur mark only when it is big enough, and text needs words', () => {
  assert.deepEqual(spanned({ x: 50, y: 40 }, { x: 10, y: 20 }), { x: 10, y: 20, w: 40, h: 20 });
  assert.deepEqual(markFrom('box', { x: 0, y: 0 }, { x: 30, y: 20 }), { kind: 'box', x: 0, y: 0, w: 30, h: 20 });
  assert.deepEqual(markFrom('blur', { x: 30, y: 20 }, { x: 0, y: 0 }), { kind: 'blur', x: 0, y: 0, w: 30, h: 20 });
  assert.equal(markFrom('box', { x: 0, y: 0 }, { x: 2, y: 30 }), null, 'a sliver is a slip, not a box');
  assert.deepEqual(markFrom('arrow', { x: 0, y: 0 }, { x: 10, y: 0 }), { kind: 'arrow', x1: 0, y1: 0, x2: 10, y2: 0 });
  assert.equal(markFrom('text', { x: 5, y: 5 }, { x: 5, y: 5 }, '   '), null);
  assert.deepEqual(markFrom('text', { x: 5, y: 5 }, { x: 5, y: 5 }, ' Wrong count '), { kind: 'text', x: 5, y: 5, text: 'Wrong count' });
  const [left, right] = arrowHead(0, 0, 100, 0, 10);
  assert(left[0] < 100 && right[0] < 100 && Math.sign(left[1]) === -Math.sign(right[1]), 'the head points back from the tip on both sides');
});

test('a click picks the smallest thing under the pointer, lifted to the control it sits in, and boxes it with a little room', () => {
  const button = { id: 'button', x: 100, y: 100, w: 80, h: 30 };
  const glyph = { id: 'glyph', x: 104, y: 106, w: 16, h: 16 };
  const card = { id: 'card', x: 0, y: 0, w: 400, h: 300 };
  const targets = [card, button, glyph];
  assert.equal(targetAt(targets, { x: 110, y: 110 }).id, 'glyph');
  assert.equal(targetAt(targets, { x: 110, y: 110 }, target => (target === glyph ? button : undefined)).id, 'button', 'an icon inside a button picks the button');
  assert.equal(targetAt(targets, { x: 300, y: 250 }).id, 'card');
  assert.equal(targetAt(targets, { x: 500, y: 500 }), null);
  assert.deepEqual(markAround('box', { ...button, label: 'button “Approve”' }, { width: 1000, height: 800 }), { kind: 'box', x: 96, y: 96, w: 88, h: 38, element: 'button “Approve”' });
  assert.deepEqual(markAround('blur', { x: 0, y: 2, w: 20, h: 10 }, { width: 22, height: 800 }), { kind: 'blur', x: 0, y: 0, w: 22, h: 16 }, 'the room stops at the screenshot edge');
});

test('somebody who signs in starts with an empty trail, at the page they are on', () => {
  clearBuffers();
  rememberRoute('#work/12');
  rememberRequest({ url: '/api/bootstrap', status: 401 });
  rememberConsole({ level: 'error', args: ['broken'] });
  clearBuffers('#now');
  assert.deepEqual(buffers(), { console: [], requests: [], trail: ['#now'] });
});

test('the trail keeps the last pages visited without their queries or repeats', () => {
  clearBuffers();
  rememberRoute('#now');
  rememberRoute('#now');
  rememberRoute('#work/12?token=secret');
  rememberRoute('javascript:alert(1)');
  assert.deepEqual(buffers().trail, ['#now', '#work/12']);
  for (let index = 0; index < trailLimit + 3; index++) rememberRoute(`#work/${index}`);
  assert.equal(buffers().trail.length, trailLimit);
});

test('the suggested title is the page name and the first sentence of what happened, and says when something is missing or confusing', async () => {
  const { suggestTitle } = await import('../public/core/report-looks.js');
  assert.equal(suggestTitle('Now', 'The count says 9. Only 7 rows show.'), 'Now: The count says 9.');
  assert.equal(suggestTitle('Runs', 'Filter by repository.', 'idea'), 'Missing on Runs: Filter by repository.');
  assert.equal(suggestTitle('Runs', 'Is it still going?', 'confusing'), 'Confusing on Runs: Is it still going?');
  assert.equal(suggestTitle('Work', 'Retry does nothing\nsecond line'), 'Work: Retry does nothing');
  assert.equal(suggestTitle('Now', '  '), '');
  assert.equal(suggestTitle('Now', '1. A count here. Please.\n2. '), 'Now: A count here.', 'the number of a mark is no title');
  assert.equal(suggestTitle('Now', '1. \n2. '), '');
  assert.equal(suggestTitle('', 'A button for Claude Code. Here.', 'idea'), 'A button for Claude Code', 'a picture of another app has no page of Unfold to name');
});

test('a marker stroke becomes a mark once it goes somewhere, and leaves out the points a slow hand repeats', () => {
  assert.equal(strokeFrom([]), null);
  assert.equal(strokeFrom([{ x: 10, y: 10 }, { x: 12, y: 11 }]), null, 'a click with a shaky hand is no stroke');
  assert.equal(strokeFrom([{ x: 0, y: 0 }, { x: 9, y: 0 }], 12), null, 'a wide screenshot shown small asks for a longer stroke');
  const stroke = strokeFrom([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 20, y: 5 }, { x: 40, y: 0 }]);
  assert.deepEqual(stroke, { kind: 'pen', points: [{ x: 0, y: 0 }, { x: 20, y: 5 }, { x: 40, y: 0 }] });
  assert.deepEqual(strokeBounds(stroke.points), { x: 0, y: 0, w: 40, h: 5 });
});

test('a circle names what it is drawn round, and in an empty spot the part of the page it is in', () => {
  const card = { id: 'card', x: 0, y: 0, w: 400, h: 300 };
  const button = { id: 'button', x: 100, y: 100, w: 80, h: 30 };
  const glyph = { id: 'glyph', x: 104, y: 106, w: 16, h: 16 };
  const targets = [card, button, glyph];
  assert.deepEqual(targetOf(targets, { x: 92, y: 92, w: 96, h: 46 }), { target: button, inside: false });
  assert.deepEqual(targetOf(targets, { x: 102, y: 104, w: 20, h: 20 }, target => (target === glyph ? button : undefined)), { target: button, inside: false }, 'a circle round the icon of a button names the button');
  assert.deepEqual(targetOf(targets, { x: 250, y: 200, w: 60, h: 40 }), { target: card, inside: true });
  assert.equal(targetOf(targets, { x: 500, y: 500, w: 40, h: 40 }), null);
});

test('one line round several things names each of them, in the order a person reads them', () => {
  const header = { id: 'header', x: 0, y: 50, w: 1100, h: 120 };
  const copy = { id: 'copy', x: 660, y: 70, w: 80, h: 28 };
  const open = { id: 'open', x: 760, y: 71, w: 170, h: 28 };
  const glyph = { id: 'glyph', x: 764, y: 78, w: 14, h: 14 };
  const cancel = { id: 'cancel', x: 950, y: 69, w: 130, h: 28 };
  const title = { id: 'title', x: 0, y: 80, w: 500, h: 30 };
  const targets = [header, cancel, glyph, open, copy, title];
  const lift = target => (target === glyph ? open : undefined);
  const round = { x: 640, y: 55, w: 460, h: 60 };
  assert.deepEqual(enclosedBy(targets, round, lift).map(target => target.id), ['copy', 'open', 'cancel']);
  assert.deepEqual(enclosedBy(targets, { x: 762, y: 76, w: 20, h: 20 }, lift), [], 'the glyph alone is not the button it sits in');
  assert.deepEqual(enclosedBy([copy, { ...copy, id: 'label' }], round), [copy], 'two things on the same spot count once');
  assert.deepEqual(enclosedBy(targets, { x: 300, y: 140, w: 40, h: 20 }), [], 'an empty spot holds nothing');
});

test('an empty spot has a nearest neighbour on each side, and none of them is what it lies over', () => {
  const header = { id: 'header', x: 0, y: 50, w: 1100, h: 60 };
  const title = { id: 'title', x: 0, y: 64, w: 300, h: 30 };
  const glyph = { id: 'glyph', x: 700, y: 70, w: 14, h: 14 };
  const copy = { id: 'copy', x: 694, y: 64, w: 80, h: 28 };
  const cancel = { id: 'cancel', x: 800, y: 64, w: 130, h: 28 };
  const bar = { id: 'bar', x: 0, y: 0, w: 1100, h: 48 };
  const card = { id: 'card', x: 0, y: 130, w: 1100, h: 300 };
  const far = { id: 'far', x: 0, y: 460, w: 1100, h: 200 };
  const targets = [far, header, cancel, glyph, copy, title, card, bar];
  const spot = { x: 450, y: 60, w: 100, h: 40 };
  const ids = Object.fromEntries(Object.entries(sidesOf(targets, spot, target => (target === glyph ? copy : undefined))).map(([side, found]) => [side, found.map(target => target.id)]));
  assert.deepEqual(ids, { left: ['title'], right: ['copy', 'cancel'], above: ['bar'], below: ['card', 'far'] });
  assert.deepEqual(crossedBy(targets, spot), [], 'inside the header it crosses nothing');
  assert.deepEqual(crossedBy(targets, { x: 260, y: 60, w: 100, h: 40 }), [title]);
});

test('a mark between two parts of a page names both, and one in a gap names what is next to it', () => {
  const tile = { id: 'tile', x: 0, y: 0, w: 200, h: 100 };
  const label = { id: 'label', x: 10, y: 60, w: 100, h: 30 };
  const card = { id: 'card', x: 0, y: 120, w: 600, h: 300 };
  const targets = [label, tile, card];
  assert.deepEqual(touchedBy(targets, { x: 50, y: 40, w: 200, h: 100 }), [tile, card], 'what is most like the mark comes first and a part of it is left out');
  assert.deepEqual(touchedBy(targets, { x: 20, y: 104, w: 40, h: 10 }), [tile, card]);
  assert.deepEqual(touchedBy(targets, { x: 900, y: 900, w: 10, h: 10 }), [], 'far from everything it names nothing');
});

test('two marks or more get a number in the order they were drawn, and a label or a blur gets none', () => {
  const pen = { kind: 'pen', points: [{ x: 40, y: 60 }, { x: 90, y: 30 }] };
  const box = { kind: 'box', x: 2, y: 500, w: 80, h: 30 };
  const arrow = { kind: 'arrow', x1: 398, y1: 599, x2: 300, y2: 300 };
  const label = { kind: 'text', x: 10, y: 10, text: 'here' };
  const blur = { kind: 'blur', x: 0, y: 0, w: 10, h: 10 };
  assert.deepEqual(numberedMarks([pen, label, blur]), [], 'one mark needs no number');
  assert.deepEqual(numberedMarks([pen, label, box, blur, arrow]), [pen, box, arrow]);
  const picture = { width: 400, height: 600 };
  assert.deepEqual(numberSpot(pen, picture, 10), { x: 35, y: 25 }, 'just outside the corner of what a stroke goes round');
  assert.deepEqual(numberSpot(box, picture, 10), { x: 10, y: 495 }, 'never cut off by the edge');
  assert.deepEqual(numberSpot(arrow, picture, 10), { x: 390, y: 590 }, 'the tail of an arrow, so the tip stays free');
});

test('a line for each number is added to what was said, and a number without words is left out again', () => {
  assert.deepEqual(withMarkLines('', 2), { text: '1. \n2. ', caret: 3 });
  assert.deepEqual(withMarkLines('This page misses two things.\n', 2), { text: 'This page misses two things.\n1. \n2. ', caret: 32 });
  assert.deepEqual(withMarkLines('1. A button here', 3), { text: '1. A button here\n2. \n3. ', caret: 20 });
  assert.deepEqual(withMarkLines('1. A button\n2) A count', 2), { text: '1. A button\n2) A count', caret: 22 });
  assert.equal(hasMarkLines('1. A button\n2) A count', 2), true);
  assert.equal(hasMarkLines('1. A button and 2. more', 2), false, 'a number in the middle of a line is no line');
  assert.equal(withoutEmptyMarkLines('1. A button\n2. \n3. A count'), '1. A button\n3. A count');
  assert.equal(withoutEmptyMarkLines('1. \n2. '), '');
  assert.equal(withoutEmptyMarkLines('It shows 1.5 of 2.\n\nNothing else.'), 'It shows 1.5 of 2.\n\nNothing else.');
});

test('a marked-up picture as work says what is expected, where it was seen and which file shows it', async () => {
  const { workBrief, workPicture } = await import('../public/core/report-looks.js');
  assert.equal(workBrief({ happened: ' I expect a button here. ', page: 'Retry webhooks', route: '#work/184', elements: ['inside article “Claude Code”'], files: [workPicture, 'console.json'] }), [
    'I expect a button here.', '',
    'Where:', '- Page: Retry webhooks (#work/184)', '- Marked: inside article “Claude Code”', '- marked-up-screenshot.png shows it, with the marks drawn on it', '- console.json holds what the browser logged',
  ].join('\n'));
  assert.equal(workBrief({ happened: 'It says 9.', expected: 'It says 7.', files: [workPicture] }), 'It says 9.\n\nWhat I expected:\nIt says 7.\n\nWhere:\n- marked-up-screenshot.png shows it, with the marks drawn on it', 'a picture of another app names no page of Unfold');
  assert.equal(workBrief({ happened: 'Only words.' }), 'Only words.');
  assert.equal(workBrief({ happened: 'A button.', route: '#now' }), 'A button.\n\nWhere:\n- Page: #now', 'an administrator’s copy knows the address, not the name of the page');
});

test('a followed report shows where it stands, the proof and the team’s words as text, and a reply box unless it is being filed', async () => {
  const { followRow } = await import('../public/screens/report/follow.js');
  const { stageLooks } = await import('../public/core/report-looks.js');
  const line = followRow({
    id: 'r1', title: 'Approve <does> nothing', status: 'filed', url: 'https://forgejo.test/acme/unfold/issues/252', createdAt: '2026-10-12T08:00:00.000Z',
    stage: 'shipped', words: 'Fixed in 0.4.0-rc.75', unread: true, others: 2, joined: false,
    fix: { number: '351', url: 'https://forgejo.test/acme/unfold/pulls/351', merged: true }, release: { tag: '0.4.0-rc.75', url: 'https://forgejo.test/r', live: true },
    comments: [{ author: 'ryangr0', text: '<img src=x onerror=alert(1)>', at: '2026-10-12T09:00:00.000Z', mine: false }],
  });
  assert.match(line, /Fixed in 0\.4\.0-rc\.75/);
  assert.match(line, /Fixed by <a href="https:\/\/forgejo\.test\/acme\/unfold\/pulls\/351"[^>]*>acme\/unfold#351<\/a>/);
  assert.match(line, /live in <a [^>]*>0\.4\.0-rc\.75<\/a>/);
  assert.match(line, /2 other people hit this too/);
  assert.match(line, /Approve &lt;does&gt; nothing/);
  assert.doesNotMatch(line, /<img/, 'tracker text is escaped');
  assert.match(line, /data-action="report-copy-prompt"[^>]*data-prompt="Read the Unfold report “Approve &lt;does&gt; nothing” with the unfold_get_report tool \(id r1\)\./);
  assert.match(line, /data-form="report-reply"/);
  assert.match(line, /<summary[^>]* data-unread/);
  const filed = { id: 'r4', title: 'A button', status: 'filed', url: 'https://app.clickup.com/t/86c0abc12', createdAt: '2026-12-25T08:00:00.000Z', stage: 'got-it', words: 'Got it', unread: false, others: 0, joined: false, comments: [], here: false, closed: false };
  assert.match(followRow(filed, { startable: true }), /data-action="report-start"/, 'a ticket no agent has yet becomes work, with its picture');
  assert.doesNotMatch([followRow(filed), followRow({ ...filed, closed: true }, { startable: true }), followRow({ ...filed, work: { id: '7', state: 'queued', ended: false } }, { startable: true })].join(''), /report-start/);
  assert.doesNotMatch(followRow({ id: 'r2', title: 'Underway', status: 'retrying', createdAt: '2026-10-12T08:00:00.000Z', stage: 'waiting', words: 'Waiting for the tracker', unread: false, others: 0, joined: false, comments: [], here: false, closed: false }), /report-reply/, 'nothing to reply on before it is filed');
  const stayed = followRow({ id: 'r3', title: 'Old one', status: 'filed', url: 'https://earlier.test/acme/shop/issues/9', createdAt: '2026-10-12T08:00:00.000Z', stage: 'got-it', words: 'In the earlier tracker', unread: false, others: 0, joined: false, comments: [], here: false, closed: false, elsewhere: true });
  assert.doesNotMatch(stayed, /report-reply/, 'no box for words that would land on another issue');
  assert.match(stayed, /this one stayed behind\. <a href="https:\/\/earlier\.test\/acme\/shop\/issues\/9"[^>]*>Open it there<\/a>/);
  const stages = ['filing', 'waiting', 'not-filed', 'kept', 'got-it', 'looking', 'needs-info', 'replied', 'fix-coming', 'fix-merged', 'fixed', 'shipped', 'duplicate', 'not-planned', 'closed'];
  assert.deepEqual(Object.keys(stageLooks).sort(), [...stages].sort(), 'every stage the server names has a look');
});

test('a report without a tracker says who reads the reply, and once its work ended asks whether it is there now', async () => {
  const { followRow } = await import('../public/screens/report/follow.js');
  const kept = { id: 'r3', title: 'A button', status: 'kept', createdAt: '2026-12-25T08:00:00.000Z', stage: 'replied', words: 'Eva answered', unread: true, others: 0, joined: false, here: true, closed: false, comments: [{ author: 'Iris', text: 'Firefox', at: '2026-12-25T09:00:00.000Z', mine: true }] };
  const answered = followRow(kept);
  assert.match(answered, /The administrators of this Unfold read it\./);
  assert.match(answered, /<li class="message" data-own><p class="message-from"><span>You<\/span>/);
  assert.match(answered, /No longer needed/);
  assert.doesNotMatch(answered, /class="picture"|Open the page/, 'without a picture there is none to show, and nothing is there to look at yet');
  const ended = followRow({ ...kept, stage: 'fix-merged', words: 'Merged. Is it there now?', work: { id: '7', state: 'done' }, screenshot: true, route: '#work/42' });
  assert.match(ended, /<a href="\/api\/reports\/r3\/screenshot" target="_blank"/, 'the picture says what it was about');
  assert.match(ended, /href="#work\/42"[^>]*>.*Open the page/, 'and one press goes to the page to look');
  assert.match(ended, /became <a href="#work\/7">Work Item 7<\/a>/);
  assert.match(ended, /data-action="report-settle"[\s\S]*Yes, it is there/);
  assert.match(ended, /Is it not there yet\?/);
  assert.doesNotMatch(followRow({ ...kept, stage: 'fixed', words: 'Done', closed: true }), /report-settle/, 'a closed report asks nothing');
});

test('Your reports stand on one line each, and only what asks the person something or what a notice led to stands open', async () => {
  const { followList } = await import('../public/screens/report/follow.js');
  const base = { status: 'kept', createdAt: '2026-12-25T08:00:00.000Z', unread: false, others: 0, joined: false, here: true, closed: false, comments: [] };
  const reports = [{ ...base, id: 'r1', title: 'One', stage: 'kept', words: 'Waits for an answer' }, { ...base, id: 'r2', title: 'Two', stage: 'needs-info', words: 'Eva asks something' }, { ...base, id: 'r3', title: 'Three', stage: 'looking', words: 'Seen by Eva' }];
  const opened = markup => [...markup.matchAll(/<details id="report-follow-(\w+)"[^>]* open>/g)].map(([, id]) => id);
  assert.deepEqual(opened(followList(reports)), ['r2']);
  assert.deepEqual(opened(followList(reports, { chosen: 'r3' })), ['r3']);
  assert.match(followList([]), /You have not reported anything yet/);
});

test('news about a report is announced once per stage', async () => {
  const { noticeFor } = await import('../public/core/report-follow.js');
  const reports = [{ id: 'a', title: 'Approve does nothing', words: 'Fixed in 0.4.0-rc.75', unread: true }, { id: 'b', title: 'Old', words: 'Got it', unread: false }];
  assert.equal(noticeFor(reports, {}), 'Your report “Approve does nothing”: Fixed in 0.4.0-rc.75. Open Report a problem to see it.');
  assert.equal(noticeFor(reports, { a: 'Fixed in 0.4.0-rc.75' }), '', 'already announced');
  assert.match(noticeFor(reports, { a: 'Fix merged' }), /: Fixed/, 'a new stage is news again');
});

test('the Reports page puts who waits longest first and closed reports away, and names people and pages as text', async () => {
  const { placeName } = await import('../public/core/report-desk.js');
  const { alsoRows } = await import('../public/screens/now/also.js');
  const { reportsPage } = await import('../public/screens/reports/list.js');
  const { reportPage } = await import('../public/screens/reports/report.js');
  const report = { id: 'a1', title: 'No <b>button</b>', status: 'kept', kind: 'idea', createdAt: '2026-12-25T08:00:00.000Z', reporter: 'Iris', mine: false, happened: '<img src=x onerror=alert(1)>', expected: '', page: { route: '#work/42', marked: ['1. inside article “Claude Code”', '2. <b>heading</b>'] }, screenshot: true, stage: 'kept', words: 'Waits for an answer', waiting: true, waitingSince: '2026-12-25T08:00:00.000Z', notes: [] };
  const page = reportsPage({ reports: [report, { ...report, id: 'a2', waiting: false, stage: 'fix-coming', words: 'An agent works on it' }, { ...report, id: 'a3', waiting: false, outcome: 'done', closedAt: '2026-12-25T09:00:00.000Z', stage: 'fixed', words: 'Done' }] });
  assert.ok(page.indexOf('1 report waits for an answer') < page.indexOf('Answered or in progress') && page.indexOf('Answered or in progress') < page.indexOf('desk-closed'));
  assert.doesNotMatch(page, /<b>button/);
  assert.match(reportsPage({ reports: [] }), /When someone presses the flag/);
  assert.match(reportsPage({ reports: [], target: 'Forgejo acme/app' }), /only when the tracker keeps refusing it/);

  const one = reportPage(report, { canStart: true });
  assert.doesNotMatch(one, /<img src=x/);
  assert.match(one, /data-action="desk-start"/);
  assert.match(one, /<a href="#work\/42">Work Item 42<\/a>/);
  assert.match(one, /<div>1\. inside article “Claude Code”<\/div><div>2\. &lt;b&gt;heading&lt;\/b&gt;<\/div>/, 'each mark has a line of its own');
  assert.match(one, /<h2[^>]*>Iris waits for an answer<\/h2>/, 'the first line says who waits');
  assert.match(reportPage({ ...report, stage: 'looking', words: 'Seen by Eva' }), /Iris waits for an answer[\s\S]*Seen by Eva\./, 'being seen is no answer yet');
  assert.match(one, /Answer Iris/);
  assert.match(reportPage({ ...report, page: { marked: [] } }), /Missing in another app/);
  assert.doesNotMatch(reportPage({ ...report, page: { marked: [] }, screenshot: false }), /another app/);
  assert.doesNotMatch(one, /desk-file/, 'nothing to send it to');
  assert.match(reportPage(report, { target: 'Forgejo acme/app' }), /Send to Forgejo acme\/app/);
  const linked = reportPage({ ...report, work: { id: '7', state: 'done', startedBy: 'Eva', fix: { number: '12', url: 'javascript:alert(1)', merged: true } } }, { canStart: true, target: 'Forgejo acme/app' });
  assert.doesNotMatch(linked, /desk-start|desk-file|javascript:/);
  assert.match(reportPage({ ...report, outcome: 'declined' }), /desk-reopen/);
  const ticket = reportPage({ ...report, status: 'filed', url: 'https://app.clickup.com/t/86c0abc12' }, { canStart: true, target: 'ClickUp · List 901' });
  assert.match(ticket, /Answers go in the ticket[\s\S]*data-action="desk-start"[\s\S]*href="https:\/\/app\.clickup\.com\/t\/86c0abc12"/);
  assert.doesNotMatch(ticket, /desk-answer"|desk-close|desk-file|waits for an answer/, 'a ticket is answered where it is');

  assert.deepEqual(['#now', '#work/42', '#settings/task-setup', '#', '#projects'].map(placeName), ['Now', 'Work Item 42', 'Settings: task setup', 'Now', 'Projects']);
  const onNow = reports => alsoRows({ reports }, { now: Date.parse('2026-12-25T10:00:00Z') });
  const report1 = { id: 'a1', title: 'No <b>button</b>', reporter: 'Iris', mine: false, impact: 'blocks', waitingSince: '2026-12-25T08:00:00.000Z' };
  assert.deepEqual(onNow({ waiting: 0, total: 3, next: [] }), [], 'no row while nobody waits');
  assert.match(onNow({ waiting: 1, total: 3, next: [report1] })[0], /href="#reports\/a1"[^>]*>No &lt;b&gt;button&lt;\/b&gt;<[\s\S]*Iris reported this and waits for an answer\./);
  assert.match(onNow({ waiting: 4, total: 5, next: [report1] })[0], />4 reports wait for an answer<[\s\S]*The oldest is “No &lt;b&gt;button&lt;\/b&gt;”\./);
});

test('without a tracker a page of Unfold goes to an administrator first, and an agent comes first for an administrator and for another application', async () => {
  const { reportChoices } = await import('../public/core/report-looks.js');
  const choices = given => reportChoices({ kept: true, administers: false, mayStartWork: true, picture: false, ...given });
  assert.deepEqual(choices({}), { workFirst: false, fileLabel: 'Send to an administrator' });
  assert.deepEqual(choices({ picture: true }), { workFirst: true, fileLabel: 'Send to an administrator' });
  assert.deepEqual(choices({ administers: true }), { workFirst: true, fileLabel: 'Keep it for later' });
  assert.deepEqual(choices({ administers: true, mayStartWork: false }), { workFirst: false, fileLabel: 'File report' });
  assert.deepEqual(choices({ mayStartWork: false, picture: true }), { workFirst: false, fileLabel: 'Send to an administrator' });
  assert.deepEqual(choices({ kept: false, picture: true }), { workFirst: false, fileLabel: 'File report' }, 'a tracker takes every report first');
});
