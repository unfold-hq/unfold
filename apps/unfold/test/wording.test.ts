import assert from 'node:assert/strict';
import test from 'node:test';
import type { User } from '../src/types.ts';
import type { PloegDetail } from '../src/ploeg.ts';
import type { WorkItemFacts } from '../src/cards/facts.ts';
import { LinkError } from '../src/links.ts';
import type { ChangedDiff } from '../src/link-providers/index.ts';
import { pathRules } from '../src/review/path-rules.ts';
import { WordingService, mostChanges, mostUndoFiles } from '../src/review/wording-service.ts';
import { amountsIn, daysIn, likeness, quotedIn, wordingOf } from '../src/review/wording.ts';
import { textSource } from '../src/review/readable-text.ts';
import { application, request } from './api-support.ts';

const rules = pathRules(undefined);
const diff = (path: string, ...lines: string[]): ChangedDiff => ({ path, diff: `@@ -1,9 +1,9 @@\n${lines.join('\n')}\n` });
const read = (files: ChangedDiff[], task = 'Make it nicer') => wordingOf(files, task, rules);
const said = (files: ChangedDiff[], task?: string) => read(files, task).changes.map(({ name, of, before, after }) => [[of, name].filter(Boolean).join(' '), before, after]);

test('a text that changes is paired with the one it replaces', () => {
  assert.deepEqual(said([diff('src/texts.js', "-  empty: 'Your cart is empty.',", "+  empty: 'Nothing in your cart yet.',", "+  gift: 'Add a gift card',")]), [
    ['empty', 'Your cart is empty.', 'Nothing in your cart yet.'], ['gift', null, 'Add a gift card'],
  ]);
});

test('texts are read from the kinds of files that hold them', () => {
  const cases: [string, string, string][] = [
    ['views/cart.blade.php', '+  <h1 class="big title">Your cart</h1>', 'Your cart'],
    ['src/Cart.vue', '+  <button :title="t(\'Empty the cart\')" class="btn btn-primary">', 'Empty the cart'],
    ['src/Cart.tsx', '+  <p>You have {count} loaves left</p>', 'You have … loaves left'],
    ['src/cart.js', '+  html = `<p class="note">Total: ${money(total)} including VAT</p>`;', 'Total: … including VAT'],
    ['src/cart.js', "+  html = `<b>${n === 1 ? 'one loaf left' : 'more loaves left'}</b>`;", 'one loaf left'],
    ['app/cart.py', '+    flash(f"Added {name} to your cart")', 'Added … to your cart'],
    ['lang/nl.json', '+  "cart.empty": "Leeg",', 'Leeg'],
    ['locale/nl/django.po', '+msgstr "Je winkelwagen is leeg"', 'Je winkelwagen is leeg'],
    ['config/locales/nl.yml', '+  empty: Je winkelwagen is leeg', 'Je winkelwagen is leeg'],
    ['res/values/strings.xml', '+    <string name="empty">Your cart is empty</string>', 'Your cart is empty'],
  ];
  for (const [path, line, text] of cases) assert.equal(read([diff(path, line)]).changes[0]?.after, text, path);
});

test('what only the machine reads is left out', () => {
  const lines = ["+const pay = require('the pay library');", "+  // Say thank you to the visitor", "+  console.log('Paid the order now');", "+  row.className = 'card card-wide is-open';", "+  db.query('SELECT name FROM products WHERE id = 1');", "+  fetch('/api/orders/latest');", "+  on('keydown', 'Enter');", "+  run('git commit -m now');", "+  const width = 320;", "+  const timeoutMs = 5000;"];
  assert.deepEqual(said([diff('src/pay.js', ...lines)]), []);
  assert.deepEqual(said([diff('test/pay.test.js', "+  assert.equal(text, 'Your cart is empty.');"), diff('docs/pay.md', '+Say thank you to everybody.'), diff('package.json', '+  "description": "The shop of a bakery",'), diff('locale/nl/django.po', '+msgid "Your cart is empty"', '+"Last-Translator: Somebody Else\\n"')]), []);
  for (const path of ['public/site.css', 'image.png', 'package-lock.json', '.gitlab-ci.yml', 'openapi.yaml']) assert.equal(textSource(path), null, path);
});

test('CSS classes are no text, also when they stand on their own', () => {
  const lines = ["+    'baked' => 'inline-flex items-center rounded px-2 bg-green-100 text-green-800',", "+    'sold_out' => 'hidden md:flex text-red-600',", "+    return 'btn btn-primary active';", "+    $classes = $wide ? 'block space-y-[2px]' : 'grid gap-4';"];
  assert.deepEqual(said([diff('app/Enums/LoafState.php', ...lines)]), []);
  assert.deepEqual(said([diff('resources/views/loaf.blade.php', "+            ? 'block py-2 border-l-4 border-indigo-400 text-base font-medium'", "+            : 'block py-2 border-l-4 border-transparent text-base hover:text-gray-800';")]), []);
  assert.deepEqual(said([diff('src/shop.js', "+  hint: 'top-up your card at the counter',", "+  note: 'self-service bread',")]).map(([, , after]) => after), ['top-up your card at the counter', 'self-service bread']);
});

test('the line that names a class is no text, and what the class says is', () => {
  const lines = ['+final class BakeLoaf extends Command implements ShouldQueue', '+abstract class Oven', '+enum LoafState: string', '+trait Bakes', '+interface Baker extends Person', '+    Collection $loaves', '+    | Ovens', "+    protected $description = 'Bake the loaves of today';"];
  assert.deepEqual(said([diff('app/Console/BakeLoaf.php', ...lines)]), [['description', null, 'Bake the loaves of today']]);
  assert.deepEqual(said([diff('src/Loaf.vue', '+export default class LoafCard extends Card', "+import LoafCard from '@/components/LoafCard.vue'")]), []);
  assert.deepEqual(said([diff('shop/loaf.php', ' <p>', '-Our class breads', '+Our first class breads', ' </p>')]), [['', 'Our class breads', 'Our first class breads']], 'a PHP page still holds text');
});

test('a function call is no text, and a text it is given is', () => {
  const calls = ['+  <div wire:click="bake(1, 2)" x-show="open && ! busy">', '+  <x-link :active="request()->routeIs(\'loaves\')" wire:navigate>', '+  @if (count($loaves) > 0)', '+  if (file.size > 2097152) {', '+  <x-dot :active="$state == App\\LoafState::Baked ? true : false"/>'];
  assert.deepEqual(said([diff('resources/views/loaves.blade.php', ...calls)]), []);
  assert.deepEqual(said([diff('src/theme.js', "+  shade: 'rgba(15, 15, 20, 0.55)',", "+  ease: 'cubic-bezier(0.4, 0, 0.2, 1)',", "+  width: 'min(600px, 70vh)',")]), []);
  assert.deepEqual(said([diff('resources/views/loaves.blade.php', '+  <x-link :href="route(\'loaves\')" :label="__(\'All our loaves\')">Order now (from 9:00)</x-link>')]).map(([, , after]) => after), ['All our loaves', 'Order now (from 9:00)']);
  assert.deepEqual(said([diff('locale/nl/django.po', '+msgstr "Lees <a href=\"%(url)s\">hoe wij bakken</a>."')]).length, 1, 'a translation keeps its link');
});

test('a text that only moved is no change, and the same change in more places is one', () => {
  const moved = read([diff('src/a.js', "-  title: 'Our daily bread',"), diff('src/b.js', "+  title: 'Our daily bread',")]);
  assert.deepEqual([moved.changes, moved.otherLines], [[], 2]);
  const twice = read(['a', 'b'].map(name => diff(`src/${name}.js`, "-  name: 'Apple pie',", "+  name: 'Dutch apple pie',"))).changes;
  assert.deepEqual(twice.map(change => change.places), [2]);
});

test('an amount keeps the name of what it belongs to', () => {
  assert.deepEqual(said([diff('src/products.js', "-  { id: 'rye', name: 'Rye loaf', priceCents: 340 },", "+  { id: 'rye', name: 'Rye loaf', priceCents: 355 },")]), [['Rye loaf priceCents', '340', '355']]);
  assert.deepEqual(said([diff('src/products.json', ' {', '   "name": "Rye loaf",', '-  "price": 3.40', '+  "price": 3.55', ' }')]), [['Rye loaf price', '3.40', '3.55']]);
  assert.deepEqual(said([diff('src/shop.js', "+  cents: { 'rye-loaf': 355, croissant: 165 },")]), [['rye-loaf cents', null, '355'], ['croissant cents', null, '165']]);
  assert.deepEqual(said([diff('src/discounts.js', '-const codes = { WELCOME10: 10 };', '+const codes = { WELCOME10: 10, VAST15: 15 };')]), [['codes VAST15', null, '15']], 'every number in a file about money counts');
  assert.deepEqual(said([diff('src/retry.js', '+const attempts = 3;', '+const share = open ? percent : 0;')]), [], 'a new number that only the code needs is left out');
  assert.deepEqual(said([diff('src/retry.js', '-const attempts = 3;', '+const attempts = 5;')]), [['attempts', '3', '5']]);
});

test('a day is read the way its language counts months', () => {
  const days = (path: string, line: string) => read([diff(path, line)]).changes.map(change => change.after);
  assert.deepEqual(days('src/prices.js', '+  from: new Date(2027, 1, 1),'), ['2027-02-01']);
  assert.deepEqual(days('app/prices.py', '+    start = date(2027, 2, 1)'), ['2027-02-01']);
  assert.deepEqual(days('app/Prices.php', "+    $from = Carbon::parse('2027-02-01');"), ['2027-02-01']);
});

test('the task gives quotes, amounts and days in Dutch and in English', () => {
  assert.deepEqual(quotedIn('Zet "Bedankt!" of “Tot ziens” op de knop, niet `Verstuur`, en don\'t touch \'Annuleren\'.'), ['Bedankt!', 'Tot ziens', 'Verstuur', 'Annuleren']);
  assert.deepEqual(amountsIn('Van € 14,95 naar €15.95, vanaf € 1.250, 9% btw, 21 procent, 40 euro en 12.50.').map(({ value, unit }) => [value, unit]), [[14.95, 'money'], [15.95, 'money'], [1250, 'money'], [9, 'percent'], [21, 'percent'], [40, 'money'], [12.5, 'money']]);
  assert.deepEqual(amountsIn('Order 12345 on 1.2.2027 at 9.30.12, 3 loaves, version 2.4\nOpen van 8.00 tot 17.00 uur'), []);
  assert.deepEqual(daysIn('Vanaf 1 februari 2027, tot en met 7 mrt, on May 5th, 2027-06-08 en 9-10-2027').map(({ day, month }) => `${day}/${month}`), ['1/2', '7/3', '5/5', '8/6', '9/10']);
  assert.deepEqual(daysIn('Gesloten van 1 tot en met 7 januari').map(({ day, month }) => `${day}/${month}`), ['1/1', '7/1']);
  assert.deepEqual(daysIn('Wij zijn 24 uur open, met 3 mannen'), []);
  assert.ok(likeness('Pay with iDEAL', 'Pay with Ideal!') > 0.6 && likeness('Pay now', 'Your cart is empty') < 0.3);
});

const verdicts = (files: ChangedDiff[], task: string) => Object.fromEntries(read(files, task).changes.map(change => [change.after, change.task?.state === 'other' ? change.task.says : change.task?.state ?? null]));

test('a text is compared with what the task has between quotes', () => {
  const task = 'Na een bestelling: "Bedankt! We bakken het vers voor je." Bij een lege wagen: "Nog leeg."';
  assert.deepEqual(verdicts([diff('src/texts.js', "+  thanks: 'Bedankt! We bakken het vers voor jou.',", "+  empty: 'Nog leeg.',", "+  other: 'Iets heel anders hier',")], task), {
    'Bedankt! We bakken het vers voor jou.': 'Bedankt! We bakken het vers voor je.', 'Nog leeg.': 'same', 'Iets heel anders hier': null,
  });
  assert.deepEqual(verdicts([diff('src/texts.js', "-  name: 'Apple pie',", "+  name: 'Apple tart',")], 'The "Apple pie" gets a new name'), { 'Apple tart': null }, 'the text the task wants gone is not what it asks for');
});

test('an amount is compared with the ones the task names', () => {
  const task = 'Appeltaart € 15,95 in plaats van € 14,95. Croissant € 1,65. Btw 9%.';
  assert.deepEqual(verdicts([diff('src/prices.js', '-  appleCents: 1495,', '+  appleCents: 1559,', '-  croissantCents: 155,', '+  croissantCents: 165,', '-  vatPercent: 21,', '+  vatPercent: 9,')], task), { 1559: '€ 15,95', 165: 'same', 9: 'same' });
  assert.deepEqual(verdicts([diff('src/limits.js', '-const limit = 3;', '+const limit = 5;')], task), { 5: null }, 'a limit is not money');
  assert.deepEqual(verdicts([diff('src/prices.js', '-  appleCents: 1495,', '+  appleCents: 1559,')], 'Raise the price of the apple pie'), { 1559: null });
});

test('a day is compared with the ones the task names', () => {
  const task = 'Vanaf 1 februari 2027 gelden nieuwe prijzen.';
  assert.deepEqual(verdicts([diff('src/prices.js', '+  from: new Date(2027, 2, 1),')], task), { '2027-03-01': '1 februari 2027' });
  assert.deepEqual(verdicts([diff('src/prices.js', '+  from: new Date(2027, 1, 1),')], task), { '2027-02-01': 'same' });
  assert.deepEqual(verdicts([diff('src/closed.js', '+  from: new Date(2027, 0, 1), until: new Date(2027, 0, 8)')], 'Gesloten van 1 tot en met 7 januari'), { '2027-01-01': 'same', '2027-01-08': null }, 'the day after the last one is how code says up to and including');
});

test('what differs from the task comes first, then amounts and days, then texts', () => {
  const { changes } = read([diff('src/prices.js', "+  note: 'Baked fresh today',", '+  breadCents: 300,', "+  thanks: 'Thank you so much for that.',")], 'Say "Thank you so much for this."');
  assert.deepEqual(changes.map(change => change.after), ['Thank you so much for that.', '300', 'Baked fresh today']);
});

test('files the forge left out and lines without words are counted, not guessed', () => {
  const result = read([{ path: 'src/big.js', diff: null }, diff('src/total.js', '-  return sum > limit;', '+  return sum >= limit;', '+', '+  // up to and including')]);
  assert.deepEqual(result, { changes: [], files: 1, unread: ['src/big.js'], otherLines: 2 });
});

const reviewer = { id: 'sso:1', name: 'robin', role: 'member' } as unknown as User;
const pullRequest = { state: 'open', forge: 'gitlab', owner: 'bakery', repo: 'shop', number: 7, url: 'https://gitlab.example/bakery/shop/-/merge_requests/7', openedAt: '2027-01-01T00:00:00Z', firstSeenAt: '2027-01-01T00:00:00Z' };
function service({ link = { provider: 'gitlab', oauth: true, linked: true } as object | undefined, pullRequests = [pullRequest], changes = async () => ({ files: [diff('src/texts.js', "+  a: 'Baked fresh today',")], complete: true }) as unknown, demo = false } = {}) {
  const asked: unknown[] = [];
  const reading = new WordingService(
    { detail: async () => ({ item: { id: '42', title: 'Say “Baked fresh today”', description: '' }, runs: [], questions: [] }) as unknown as PloegDetail, workItemFacts: async () => ({ pullRequests }) as unknown as WorkItemFacts },
    { changesLink: () => link, changes: async (...query: unknown[]) => { asked.push(query); return changes(); } } as never, { demo });
  return { reading, asked };
}

test('the change is read with the account of the person who asks', async () => {
  const { reading, asked } = service();
  const answer = await reading.read(reviewer, '42');
  assert.deepEqual(asked, [['sso:1', pullRequest.url, 'bakery/shop', 7]]);
  assert.deepEqual([answer.state, answer.provider, answer.url, answer.complete, answer.hidden], ['read', 'gitlab', pullRequest.url, true, 0]);
  assert.deepEqual(answer.changes.map(({ after, task }) => [after, task]), [['Baked fresh today', { state: 'same' }]]);
  assert.match(answer.changes[0].url!, /merge_requests\/7\/diffs#/);
});

test('what a person asked for later counts as the task, the question an agent asked does not', async () => {
  const detail = { item: { id: '42', title: 'Raise the price of the apple pie to € 15.95', description: '' }, runs: [], questions: [{ to: 'person', text: 'And the bread, € 3.40 or € 3.55?', answer: '€ 3.55', answeredBy: 'person' }] } as unknown as PloegDetail;
  const files = [diff('src/prices.js', '-  appleCents: 1495,', '+  appleCents: 1695,', '-  breadCents: 300,', '+  breadCents: 340,')];
  const verdictsWith = async (notes: string[]) => {
    const reading = new WordingService({ detail: async () => detail, workItemFacts: async () => ({ pullRequests: [pullRequest] }) as unknown as WorkItemFacts, personNotes: async () => notes.map(text => ({ at: '2027-01-02T09:00:00.000Z', by: 'sso:1', text })) },
      { changesLink: () => ({ provider: 'gitlab', oauth: true, linked: true }), changes: async () => ({ files, complete: true }) } as never, { demo: false });
    return Object.fromEntries((await reading.read(reviewer, '42')).changes.map(({ after, task }) => [after, task?.state ?? null]));
  };
  assert.deepEqual(await verdictsWith([]), { 340: 'other', 1695: 'other' });
  assert.deepEqual(await verdictsWith(['Make the pie € 16.95 instead.']), { 340: 'other', 1695: 'same' });
});

test('without an account, a right or an answer the reason is said and nothing is read', async () => {
  const state = async (options: Parameters<typeof service>[0], user = reviewer) => { const { reading, asked } = service(options); return [(await reading.read(user, '42')).state, asked.length]; };
  const failing = (code: string) => ({ changes: async () => { throw new LinkError(409, code, 'No.'); } });
  assert.deepEqual(await state({ link: { provider: 'gitlab', oauth: true, linked: false } }), ['unlinked', 0]);
  assert.deepEqual(await state({ link: null as never }), ['none', 0]);
  assert.deepEqual(await state({ pullRequests: [{ ...pullRequest, state: 'merged' }] }), ['none', 0]);
  assert.deepEqual(await state({}, { ...reviewer, role: 'viewer' } as User), ['none', 0]);
  assert.deepEqual(await state({ changes: async () => undefined }), ['unseen', 1]);
  assert.deepEqual(await state(failing('link_unreachable')), ['unread', 1]);
  assert.deepEqual(await state(failing('link_rejected')), ['relink', 1]);
});

test('a pull request that has to undo another one is compared with it, with the same account', async () => {
  const put = [diff('test/codes.test.js', '+ok(10)'), diff('src/codes.js', "-const codes = { A: 5 };", "+const codes = { A: 5, B: 10 };")];
  const right = [diff('src/codes.js', "-const codes = { A: 5, B: 10, C: 15 };", "+const codes = { A: 5, C: 15 };"), diff('test/codes.test.js', '-ok(10)')];
  const wrong = [diff('test/codes.test.js', '-ok(15)'), diff('src/codes.js', "-const codes = { A: 5, B: 10, C: 15 };", "+const codes = { A: 5, B: 10 };")];
  const undoing = async (files: ChangedDiff[], undone: () => Promise<unknown> = async () => ({ files: put, complete: true }), { description = 'Why: wrong.\n\nThis reverts merge request !4.', complete = true } = {}) => {
    const asked: unknown[] = [];
    const reading = new WordingService(
      { detail: async () => ({ item: { id: '42', title: 'Undo: a discount', description }, runs: [], questions: [] }) as unknown as PloegDetail, workItemFacts: async () => ({ pullRequests: [pullRequest] }) as unknown as WorkItemFacts },
      { changesLink: () => ({ provider: 'gitlab', oauth: true, linked: true }), changes: async (...query: unknown[]) => { asked.push(query); return query[3] === 7 ? { files, complete } : undone(); } } as never, { demo: false });
    return { asked, undo: (await reading.read(reviewer, '42')).undo };
  };
  const exact = await undoing(right);
  assert.deepEqual(exact.undo, { number: 4, url: 'https://gitlab.example/bakery/shop/-/merge_requests/4', state: 'opposite', files: [], hidden: 0 });
  assert.deepEqual(exact.asked[1], ['sso:1', pullRequest.url, 'bakery/shop', 4]);
  const { undo } = await undoing(wrong);
  assert.deepEqual([undo!.state, undo!.files.map(({ path, keeps, takes }) => [path, keeps, takes])], ['differs', [['src/codes.js', ['B', '10'], ['C', '15']], ['test/codes.test.js', ['10'], ['15']]]], 'code comes before tests');
  assert.match(undo!.files[0].url!, /merge_requests\/7\/diffs#/);
  const many = await undoing(Array.from({ length: mostUndoFiles + 3 }, (_, at) => diff(`src/${at}.js`, '+x')));
  assert.deepEqual([many.undo!.files.length, many.undo!.hidden], [mostUndoFiles, 5]);
  const state = async (...query: Parameters<typeof undoing>) => (await undoing(...query)).undo?.state ?? null;
  assert.equal(await state(right, async () => undefined), 'unread');
  assert.equal(await state(right, async () => { throw new LinkError(409, 'link_unreachable', 'No.'); }), 'unread');
  assert.equal(await state(right, undefined, { complete: false }), 'unread');
  assert.equal(await state([{ path: 'src/codes.js', diff: null }, right[1]]), 'unread', 'a file the forge left out is never called right');
  assert.equal(await state(right, undefined, { description: 'Add a discount' }), null);
  assert.equal(await state(right, undefined, { description: 'Reverts #7' }), null, 'a pull request does not undo itself');
});

test('a very long list is cut and the demo shows its own example', async () => {
  const many = Array.from({ length: mostChanges + 5 }, (_, at) => `+  t${at}: 'Loaf number ${at} of today',`);
  const { reading } = service({ changes: async () => ({ files: [diff('src/texts.js', ...many)], complete: false }) });
  const answer = await reading.read(reviewer, '42');
  assert.deepEqual([answer.changes.length, answer.hidden, answer.complete], [mostChanges, 5, false]);
  const demo = service({ demo: true });
  const sample = await demo.reading.read(reviewer, '42');
  assert.deepEqual([sample.demo, sample.state, demo.asked.length, sample.changes.length], [true, 'read', 0, 3]);
});

test('the demo answers over the API and refuses another method and an unknown Work Item', async t => {
  const api = await application('demo');
  t.after(() => api.close());
  const path = '/api/ploeg/work-items/105/wording';
  const { status, body } = await request(api.url, path);
  assert.deepEqual([status, body.demo, body.workItemId, body.changes.length], [200, true, '105', 3]);
  assert.equal((await request(api.url, path, { method: 'POST', body: {} })).status, 405);
  assert.equal((await request(api.url, '/api/ploeg/work-items/999999/wording')).status, 404);
});
