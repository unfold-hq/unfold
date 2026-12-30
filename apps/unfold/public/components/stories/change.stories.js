import { button, changeCount, changedWords, codeChange, film, latestLines, pictures, progressSteps, row, rows, stack } from '../index.js';
import { meta, story, words } from './shared.js';

export default meta('Change and progress', {
  about: 'What a change does, for someone who reads the code and for someone who does not, how far something with a fixed number of parts has come, and the last things a model wrote down.',
  uses: ['codeChange', 'changeCount', 'changedWords', 'pictures', 'film', 'progressSteps', 'latestLines'],
});

const lines = [
  { kind: 'hunk', text: '@@ -12,6 +12,8 @@ export function shipping(products)' },
  { kind: 'context', text: 'export function shipping(products) {', old: 12, new: 12 },
  { kind: 'del', text: '  return products >= 50 ? 0 : 6.95;', old: 13 },
  { kind: 'add', text: '  const total = products.reduce((sum, product) => sum + product.price * product.quantity, 0);', new: 13 },
  { kind: 'add', text: '  return total >= 50 ? 0 : 6.95;', new: 14 },
  { kind: 'context', text: '}', old: 14, new: 15 },
];

export const OneFile = story(() => codeChange({ name: 'src/checkout/shipping.js', lines, meta: button({ label: 'Comment', size: 'xs', variant: 'ghost' }) }));
export const LongLinesWrap = story(() => codeChange({ name: `src/${words.repository}/delivery-date-on-the-order-confirmation.js`, lines, wrap: true }));
export const Folded = story(() => stack([codeChange({ name: 'src/invoice.js', lines, open: false }), codeChange({ name: 'src/shipping.js', lines: [{ kind: 'note', text: 'This file is too long to show.' }], open: false })], { gap: 'sm' }));
export const Count = story(() => changeCount(128, 7));
export const Progress = story(() => stack([
  progressSteps({ label: 'Practice', items: [{ title: 'Give a task', state: 'done' }, { title: 'Answer a question', state: 'now' }, { title: 'Decide on the result', state: 'todo' }] }),
  progressSteps({ label: 'This session', items: [{ title: 'Plan', state: 'done', meta: '2 min' }, { title: 'Build', state: 'now', tone: 'live', meta: '6 min' }, { title: 'Review', state: 'todo' }, { title: 'Merge', state: 'todo' }] }),
], { gap: 'lg' }));
export const WordsAndAmounts = story(() => rows([
  row({ titleHtml: changedWords({ about: 'Free delivery from', before: '€ 50,00', after: '€ 40,00' }), meta: ['<code>delivery.ts</code>'] }),
  row({ titleHtml: changedWords({ start: 'Your order comes', before: 'tomorrow', after: 'on Tuesday', end: 'before 17:00.' }), meta: ['<code>mail.ts</code>'] }),
  row({ titleHtml: changedWords({ before: 'Call us' }), meta: ['Taken away'] }),
], { label: 'What changes', framed: true }));
export const BeforeAndAfter = story(() => pictures([
  { src: '/og-image.png', alt: 'The screen before the change', caption: 'Before', opens: 'Open the picture before the change at full size' },
  { src: '/og-image.png', alt: 'The screen after the change', caption: 'After', opens: 'Open the picture after the change at full size' },
], { label: 'The screen' }));
export const Film = story(() => film({ id: 'change-film', src: '', poster: '/og-image.png', label: 'Film of the change. It has no sound; the list below says what it shows.' }));
export const WhileAModelWorks = story(() => latestLines([words.usual, 'A message to the technician', 'Hours of a day', 'Visits of today'], { label: 'Written down so far' }));
