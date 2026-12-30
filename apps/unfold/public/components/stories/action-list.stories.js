import { actionLines } from '../../core/action-lines.js';
import { actionList, actionNow, actionPlan } from '../action-list.js';

const start = Date.parse('2026-12-30T09:12:04Z');
const at = seconds => new Date(start + seconds * 1000).toISOString();
const tool = (seconds, toolKind, title, input, extra = {}) => ({ type: 'tool', key: `c${seconds}`, id: `call-${seconds}`, at: at(seconds), toolKind, title, input, status: 'completed', paths: [], outputs: [], clipped: false, ...extra });
const read = (seconds, path) => tool(seconds, 'read', 'Read', path, { paths: [path], outputs: ['export const vat = 0.21;'] });
const words = (type, seconds, text) => ({ type, key: `e${seconds}`, at: at(seconds), text, clipped: false });

const failing = ['> shop@1.4.0 test', '> node --test', '', '✔ an empty cart costs nothing (0.4ms)', '✖ half a cent is rounded up (1.2ms)', '  AssertionError: 2.5 rounds to 3', '    actual: 2', '    expected: 3', 'ℹ tests 41', 'ℹ pass 40', 'ℹ fail 1'].join('\n');
const passing = ['> shop@1.4.0 test', '> node --test', '', 'ℹ tests 42', 'ℹ pass 42', 'ℹ fail 0'].join('\n');
const firstEdit = ['edit src/cart/total.js', '@@ line 14: -2 +3 @@', '-  const cents = Math.round(amount * 100);', '-  return cents / 100;', '+  const cents = roundHalfUp(amount * 100);', '+  if (!Number.isSafeInteger(cents)) throw new RangeError(`no amount: ${amount}`);', '+  return cents / 100;'].join('\n');
const newFile = ['new file src/cart/rounding.js', '@@ line 1: -0 +4 @@', '+/** Rounds half a cent up, also for a negative amount. */', '+export function roundHalfUp(value) {', '+  return Math.sign(value) * Math.floor(Math.abs(value) + 0.5);', '+}'].join('\n');

const worked = [
  words('stage', 0, 'Reading the task'),
  read(2, 'AGENTS.md'),
  read(4, 'src/cart/total.js'),
  read(7, 'src/cart/cart.js'),
  tool(9, 'search', 'Grep', 'Math.round', { outputs: ['src/cart/total.js:14', 'src/invoice/lines.js:52'] }),
  read(12, 'src/invoice/lines.js'),
  words('message', 21, 'The cart and the invoice each round in their own way. I give them one rule and start with a test.'),
  tool(26, 'edit', 'Edit', 'test/total.test.js', { paths: ['test/total.test.js'], outputs: [firstEdit.replace('src/cart/total.js', 'test/total.test.js')] }),
  tool(41, 'execute', 'bash', 'cd /workspace/shop && npm test', { outputs: [failing] }),
  words('thought', 118, '**Reasoning**: The failing test is the one I wrote, so it catches the fault. Math.round rounds minus 2.5 to minus 2, and the invoice needs minus 3. One helper for both files is the smallest change.'),
  tool(124, 'edit', 'Write', 'src/cart/rounding.js', { paths: ['src/cart/rounding.js'], outputs: [newFile] }),
  tool(131, 'edit', 'Edit', 'src/cart/total.js', { paths: ['src/cart/total.js'], outputs: [firstEdit] }),
  tool(139, 'edit', 'Edit', 'src/invoice/lines.js', { paths: ['src/invoice/lines.js'], outputs: [firstEdit] }),
  tool(144, 'edit', 'Edit', 'src/invoice/lines.js', { paths: ['src/invoice/lines.js'], outputs: [firstEdit] }),
  tool(150, 'execute', 'bash', 'cd /workspace/shop && npm test', { outputs: [passing] }),
  tool(226, 'other', 'mcp__clickup__get_task', '{"task":"Totals differ by a cent"}', { outputs: ['Totals differ by a cent'] }),
  tool(231, 'fetch', 'WebFetch', 'https://www.drupal.org/node/3012345', { outputs: ['Rounding in Commerce'] }),
  tool(240, 'execute', 'bash', 'git add -A && git commit -m "fix(cart): round half a cent the same way everywhere" && git push origin HEAD', { outputs: ['[agent/vik-50 1f0a4c2] fix(cart)'] }),
];
const working = [...worked.slice(0, 13), tool(150, 'execute', 'bash', 'cd /workspace/shop && npm test', { status: 'in_progress' })];
const long = Array.from({ length: 120 }, (_, index) => tool(index * 5, 'execute', 'bash', `php vendor/bin/drush config:get system.site name --include-overridden --format=yaml --uri=https://site-${index}.example.test`, { status: index === 12 ? 'failed' : 'completed', outputs: index === 12 ? ['Could not connect'] : [] }));
const plan = [['Read how totals are rounded', 'completed'], ['Write a test for half a cent', 'completed'], ['Use one rounding rule in the cart and the invoice', 'in_progress'], ['Run every test', 'pending']].map(([content, status]) => ({ content, status }));
const kept = [{ type: 'gap', key: 'g1', missing: 3 }, ...worked.slice(5, 9), { type: 'truncated', key: 't1', text: '' }];
const asking = [
  tool(41, 'execute', 'bash', 'cd /workspace/shop && npm test', { outputs: [failing], status: 'failed', expected: true }),
  { type: 'note', key: 'n60', at: at(60), text: 'Asked you a question', detail: 'Should half a cent of a refund round up as well?' },
  { type: 'note', key: 'n72', at: at(72), text: 'Asked for permission: npm install decimal.js' },
];
const cut = { type: 'end', key: 'end', at: start + 260_000, title: 'The budget ran out', reason: 'The Run may cost US$ 1,00.', note: 'Ploeg starts no new agent until a person raises the budget.', output: '', trouble: true };

const now = start + 170_000;
const lines = (items, isWorking = false) => actionLines(items, isWorking ? now : start + 260_000, { working: isWorking });

export default {
  title: 'Components/Action list',
  render: ({ id, items, isWorking = false, end = [], withPlan = false }) => `${withPlan ? actionPlan(plan, { id: `${id}-plan` }) : ''}${actionList([...lines(items, isWorking), ...end], { id, now })}`,
  args: { id: 'finished', items: worked },
  argTypes: {},
  decorators: [story => `<div class="lv lv-story"><section class="lv-panel"><div>${story()}</div></section></div>`],
  parameters: {
    layout: 'padded',
    frame: 'panel',
    about: 'What an agent did, one line for each action. The line says it in words; the command, the output and the change open under it.',
    uses: ['actionList', 'actionPlan', 'actionNow'],
  },
};

export const Finished = {};
export const Working = { args: { id: 'working', items: working, isWorking: true, withPlan: true } };
export const Stopped = { args: { id: 'stopped', items: worked.slice(0, 9), end: [cut] } };
export const ExpectedFailureAndQuestions = { args: { id: 'asking', items: asking } };
export const LongAndNarrow = { args: { items: long }, parameters: { guide: false } };
export const Incomplete = { args: { id: 'incomplete', items: kept } };
export const Now = { render: () => `${actionNow({ role: 'Builder', doing: 'Running tests npm test', actions: 14, since: start, now })}${actionNow({ role: 'Reviewer', since: start + 90_000, now })}${actionNow({ role: 'Builder', doing: 'Changing web/modules/custom/shop_invoice/src/Controller/InvoiceLineController.php and two more files', actions: 1, since: start, now })}` };
