import test from 'node:test';
import assert from 'node:assert/strict';
import { pagePaths } from '../src/refinement/pages.ts';
import type { StorySheet } from '../src/refinement/types.ts';
import { storiesPage } from '../public/screens/refine/stories.js';
import { asideTogether } from '../public/core/refine-scope.js';
import { zipOf, planner, agency, written, mends } from './refinement-support.ts';

test('a wish in words about a point that was set aside is that point, whether the model says so or it has the same name', async t => {
  const { operator: { call, rested }, model, id } = await written(t);
  const { wish } = model.answers;
  const work = async (title: string, aside: string, named = '') => {
    model.answers.wish = async asked => { const { stories: [first, ...rest], ...made } = await wish(asked) as { stories: { title: string }[] }; return { ...made, title, aside, stories: [{ ...first, title: named || first.title }, ...rest] }; };
    await call('POST', `/${id}/wishes`, { ask: 'Show me if it will rain' });
    const [made] = (await rested(id)).wishes!;
    const { wishes } = (await call('GET', `/${id}/sheet`)).body as StorySheet;
    await call('DELETE', `/${id}/wishes/${made.id}`);
    return [made.asideId, made.stories.flatMap(story => story.covers), wishes[0].why];
  };
  const aboutIt = ['x-1', ['x-1'], 'Nobody asked for it'];
  assert.deepEqual(await work('Rain on screen', 'x-1'), aboutIt);
  assert.match(model.asked.findLast(({ name }) => !mends.has(name))!.text, /set aside, by id:\nx-1 Weather widget/);
  assert.deepEqual(await work('Weather widget', 'none'), aboutIt);
  assert.deepEqual(await work('Rain on screen', 'none', 'Weather: rain per hour in a widget'), aboutIt);
  assert.deepEqual(await work('Rain on screen', 'none'), ['', [], '']);
});

test('a wish is about what was set aside when its words and the titles of its Stories name all of it', () => {
  const aside = (id: string, what: string, keep = false) => ({ id, what, keep });
  const about = (...texts: string[]) => asideTogether({ setAside: [aside('x-1', 'Newsletter'), aside('x-2', 'Print the seating plan'), aside('x-3', 'Calendar', true)] }, texts)?.id;
  assert.deepEqual([about('Tell members about new books', 'Newsletter: sign up'), about('Remind members in time', 'Reminder: link to the newsletter')], ['x-1', undefined]);
  assert.deepEqual([about('The plan on paper', 'Tables: print the seating'), about('Print the list of tables')], ['x-2', undefined]);
  assert.equal(about('Calendar'), undefined);
});

test('a wish that fails keeps its words, and one the first version covers takes no work', async t => {
  const { operator: { call, rested }, model, id } = await written(t);
  const { wish } = model.answers;
  model.answers.wish = () => ({ title: '', question: '', options: [], already: [], epic: 'new', epicTitle: '', epicOutcome: '', stories: [], changes: [] });
  await call('POST', `/${id}/wishes`, { ask: 'A list of today' });
  const failed = await rested(id);
  assert.deepEqual([failed.failure?.kind, failed.wishes!.map(entry => entry.ask)], ['wish', ['A list of today']]);
  model.answers.wish = async asked => ({ ...await wish(asked) as object, stories: [], already: ['st-1', 'st-9'] });
  await call('POST', `/${id}/wishes/w-1/answer`, {});
  const covered = await rested(id);
  assert.deepEqual([covered.failure, covered.wishes![0].already, covered.wishes![0].epic], [null, ['st-1'], null]);
  assert.match(storiesPage({ refinement: covered, mayEdit: true, reads: true, filter: 'all', open: new Set(['w-1']) }), /takes no extra work/);
});

test('a page of the prototype is known by its place', () => {
  assert.deepEqual(pagePaths(['p/src/pages/invoices.tsx', 'p/src/pages/not-found.tsx', 'p/src/pages/components/row.tsx', 'p/src/pages/invoices.test.tsx', 'p/src/routes.tsx', 'p/src/components/ui.tsx', 'p/index.html']), ['p/src/pages/invoices.tsx']);
  assert.deepEqual(pagePaths(['app/orders/page.tsx', 'app/orders/layout.tsx', 'src/routes/stock/+page.svelte', 'src/views/Home.vue']), ['app/orders/page.tsx', 'src/routes/stock/+page.svelte', 'src/views/Home.vue']);
  assert.deepEqual(pagePaths(['index.html', 'orders.html', 'app.js']), ['index.html', 'orders.html']);
});

test('a page the model does not name is asked about until it has a place', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  const page = (name: string) => `export const ${name} = () => <h1>${name} here</h1>;`;
  const files = { ...planner, ...Object.fromEntries(['Invoices', 'Day', 'Portal', 'Blank', 'Lost'].map(name => [`planner/src/pages/${name}.tsx`, page(name)])) };
  const answer = (name: string, is: string, more: object = {}) => ({ path: `src/pages/${name}.tsx`, is, screen: '', name: '', does: '', why: '', quote: `${name} here`, ...more });
  model.answers.pages = () => ({ pages: [
    answer('Invoices', 'screen', { name: 'Invoices', does: 'Sends an invoice to the ledger' }), answer('Day', 'part', { screen: 's-1' }),
    answer('Portal', 'aside', { name: 'Client portal', why: 'Nobody asked for it' }), answer('Blank', 'none'), { ...answer('Visits', 'screen', { name: 'Again' }) },
  ] });
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(files));
  await call('POST', `/${id}/read`);
  const { failure, essence, unread } = await rested(id);
  assert.equal(failure, null);
  assert.deepEqual(essence!.screens.map(screen => [screen.id, screen.name, screen.evidence.map(({ path }) => path)]), [['s-1', 'Visits', ['src/pages/Visits.tsx', 'src/pages/Day.tsx']], ['s-2', 'Invoices', ['src/pages/Invoices.tsx']]]);
  assert.deepEqual(essence!.setAside.map(entry => [entry.id, entry.what]), [['x-1', 'Weather widget'], ['x-2', 'Client portal']]);
  assert.deepEqual(unread.map(({ path }) => path), ['src/pages/Lost.tsx'], 'what gets no place is named');
  const asked = model.asked.filter(entry => entry.name === 'pages').map(({ text }) => text.split('The pages without a place:\n')[1].split('\n').length);
  assert.deepEqual(asked, [5, 1]);
});

test('a reading does not stop when the question about its pages fails', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  model.answers.pages = () => 'no answer';
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf({ ...planner, 'planner/src/pages/Invoices.tsx': 'export default 1' }));
  await call('POST', `/${id}/read`);
  const { failure, essence, unread } = await rested(id);
  assert.deepEqual([failure, essence!.screens.length, unread.map(({ path }) => path)], [null, 1, ['src/pages/Invoices.tsx']]);
});
