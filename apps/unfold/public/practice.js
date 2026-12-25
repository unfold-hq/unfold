import { escape } from './core/dom.js';
import { icon } from './core/icons.js';
import { button } from './core/ui.js';
import { formatLocale } from './core/format.js';
import { richText } from './core/guides.js';

const sum = lines => lines.reduce((total, line) => total + line.price, 0);

const today = {
  invoice(order) {
    const products = sum(order.lines);
    const shipping = this.shipping(products);
    return { products, shipping, total: products + shipping };
  },
  shipping(products) {
    return products >= 50 ? 0 : 6.95;
  },
};

const discounts = {
  all: {
    invoice(order) {
      const products = sum(order.lines);
      const discount = order.returning ? products * 0.1 : 0;
      const shipping = this.shipping(products);
      return { products, discount, shipping, total: products - discount + shipping };
    },
  },
  full: {
    invoice(order) {
      const products = sum(order.lines);
      const fullPrice = sum(order.lines.filter(line => !line.sale));
      const discount = order.returning ? fullPrice * 0.1 : 0;
      const shipping = this.shipping(products);
      return { products, discount, shipping, total: products - discount + shipping };
    },
  },
};

const unasked = {
  shipping(products) {
    return products >= 500 ? 0 : 6.95;
  },
};

const lamp = { name: 'Desk lamp', price: 80, sale: false };
const cable = { name: 'Cable, on sale', price: 40, sale: true };
const exampleOrder = { returning: true, lines: [lamp, cable] };

/** The agent's question and the two answers. The answer decides which code the agent writes. */
export const practiceQuestion = Object.freeze({
  text: 'Do products that are on sale get the 10% too?',
  answers: Object.freeze({ all: 'Yes, every product', full: 'No, only full-price products' }),
});

const saleDiscount = { all: 4, full: 0 };

function checksFor(answer, repaired) {
  const checks = [
    { name: 'A returning customer gets 10% off', holds: shop => shop.invoice({ returning: true, lines: [lamp] }).discount === 8 },
    { name: 'A new customer pays the full price', holds: shop => shop.invoice({ returning: false, lines: [lamp] }).discount === 0 },
    { name: answer === 'all' ? 'A product on sale gets the 10% too' : 'A product on sale gets nothing extra off', holds: shop => shop.invoice({ returning: true, lines: [cable] }).discount === saleDiscount[answer] },
  ];
  return repaired ? [...checks, { name: 'An order over €50 still ships for free', holds: shop => shop.invoice(exampleOrder).shipping === 0 }] : checks;
}

const source = method => {
  const lines = String(method).split('\n');
  const indent = /^\s*/.exec(lines.at(-1))[0].length;
  return lines.map((line, index) => index ? line.slice(indent) : line);
};

function lineDiff(before, after) {
  const longest = before.map(() => new Array(after.length + 1).fill(0)).concat([new Array(after.length + 1).fill(0)]);
  for (let i = before.length - 1; i >= 0; i -= 1) for (let j = after.length - 1; j >= 0; j -= 1) longest[i][j] = before[i] === after[j] ? longest[i + 1][j + 1] + 1 : Math.max(longest[i + 1][j], longest[i][j + 1]);
  const lines = [];
  let i = 0;
  let j = 0;
  while (i < before.length || j < after.length) {
    if (i < before.length && j < after.length && before[i] === after[j]) { lines.push({ kind: 'same', text: before[i] }); i += 1; j += 1; }
    else if (i < before.length && (j === after.length || longest[i + 1][j] >= longest[i][j + 1])) { lines.push({ kind: 'out', text: before[i] }); i += 1; }
    else { lines.push({ kind: 'in', text: after[j] }); j += 1; }
  }
  return lines;
}

/**
 * The change the practice agent hands over: real functions, compared line by line with the ones in use today and run
 * here on an example order and by its own tests. Before it is sent back it also moves the limit for free shipping,
 * which nobody asked for and no test covers.
 * @param {'all' | 'full'} answer
 * @param {boolean} repaired
 */
export function practiceChange(answer, repaired) {
  const shop = { ...today, ...discounts[answer], ...(repaired ? {} : unasked) };
  const files = [['invoice', 'invoice.js'], ['shipping', 'shipping.js']]
    .map(([method, name]) => ({ name, lines: lineDiff(source(today[method]), source(shop[method])) }))
    .filter(file => file.lines.some(line => line.kind !== 'same'));
  return {
    files,
    checks: checksFor(answer, repaired).map(({ name, holds }) => ({ name, passed: holds(shop) })),
    before: today.invoice(exampleOrder),
    after: shop.invoice(exampleOrder),
  };
}

const minute = 60;

/**
 * Where the person is in the practice round. `moment` is one of `give`, `read` (the agent reads the task), `ask`,
 * `build`, `decide`, `repair` and `done`; the agent works during `read`, `build` and `repair`.
 * @typedef {{ moment: string, answer: 'all' | 'full' | null, repaired: boolean, sending: boolean, hint: string, startedAt: number, seconds: number }} PracticeState
 */

/** @returns {PracticeState} */
export const practiceStart = () => ({ moment: 'give', answer: null, repaired: false, sending: false, hint: '', startedAt: 0, seconds: 0 });

const working = { read: 'ask', build: 'decide', repair: 'decide' };

/** Whether an agent works now, so the round goes on by itself. */
export const agentWorks = round => Object.hasOwn(working, round.moment);

/**
 * The round after one thing happened: `give`, `answer:all`, `answer:full`, `ready` (the agent is done), `send-back`,
 * `keep`, `change:shipping`, `change:discount`, `merge`, `look-again` or `again`. Anything that does not fit the moment changes nothing.
 * @param {PracticeState} round
 * @param {string} event
 * @param {number} at Milliseconds on any clock.
 * @returns {PracticeState}
 */
export function practiceNext(round, event, at) {
  const { moment } = round;
  if (event === 'again') return practiceStart();
  if (moment === 'give' && event === 'give') return { ...round, moment: 'read', startedAt: at };
  if (moment === 'ask' && event.startsWith('answer:')) return { ...round, moment: 'build', answer: event.slice(7) };
  if (event === 'ready' && agentWorks(round)) return { ...round, moment: working[moment] };
  if (moment === 'done' && event === 'look-again' && !round.repaired) return { ...round, moment: 'decide', sending: false, hint: '' };
  if (moment !== 'decide') return round;
  if (event === 'send-back' && !round.repaired) return { ...round, sending: true, hint: '' };
  if (event === 'keep') return { ...round, sending: false, hint: '' };
  if (event === 'change:shipping') return { ...round, moment: 'repair', repaired: true, sending: false, hint: '' };
  if (event === 'change:discount') return { ...round, sending: true, hint: 'The discount is right: it follows your answer. Look at the other amounts on the invoice.' };
  if (event === 'merge') return { ...round, moment: 'done', sending: false, hint: '', seconds: Math.round((at - round.startedAt) / 1000) };
  return round;
}

const euro = value => new Intl.NumberFormat(formatLocale() === 'nl' ? 'nl-NL' : undefined, { style: 'currency', currency: 'EUR' }).format(value);

const decisions = { give: 1, read: 1, ask: 2, build: 2, decide: 3, repair: 3, done: 3 };

function progress(moment) {
  const at = decisions[moment];
  const names = ['Give a task', 'Answer a question', 'Decide on the result'];
  const mark = index => moment === 'done' || index + 1 < at ? 'done' : index + 1 === at ? 'now' : 'ahead';
  return `<ol class="practice-progress" aria-label="Three decisions">${names.map((name, index) => `<li data-mark="${mark(index)}"${mark(index) === 'now' ? ' aria-current="step"' : ''}><span class="practice-dot" aria-hidden="true">${mark(index) === 'done' ? icon('check') : index + 1}</span><span>${name}</span></li>`).join('')}</ol>`;
}

const task = `<section class="practice-card" aria-label="The task"><p class="overline">Task</p><h3 class="practice-card-title">Give returning customers 10% off</h3><p>Somebody who ordered before pays 10% less. Show the discount on its own line of the invoice.</p></section>`;

const works = {
  read: ['Reads the task', 'Reads the code of the shop', 'Finds something the task leaves open'],
  build: ['Reads your answer', 'Writes the change', 'Runs the tests'],
  repair: ['Reads what you said', 'Puts free shipping back and adds a test', 'Runs the tests'],
};

function workMarkup(moment) {
  return `<section class="practice-card practice-work" aria-busy="true"><ol class="practice-lines">${works[moment].map(line => `<li><span class="live-dot" aria-hidden="true"></span>${line}</li>`).join('')}</ol><p class="practice-real">With real work this takes longer, and you do something else. Unfold sends you a message when it needs you.</p></section>`;
}

const amounts = [['products', 'Products'], ['discount', 'Discount'], ['shipping', 'Shipping'], ['total', 'Total']];

function invoiceMarkup({ before, after }) {
  const cell = (invoice, key) => invoice[key] === undefined ? '' : key === 'discount' && invoice[key] ? `−${euro(invoice[key])}` : key === 'shipping' && !invoice[key] ? 'Free' : euro(invoice[key]);
  const rows = amounts.map(([key, label]) => `<tr${key === 'total' ? ' class="practice-total"' : ''}><th scope="row">${label}</th><td class="num">${cell(before, key) || '—'}</td><td class="num">${cell(after, key)}</td></tr>`).join('');
  return `<section class="practice-card" aria-labelledby="practice-invoice"><h3 class="practice-card-title" id="practice-invoice">The invoice of a returning customer</h3><p class="practice-order">${exampleOrder.lines.map(line => `${escape(line.name)} ${euro(line.price)}`).join(' · ')}</p><table class="practice-invoice"><thead><tr><td></td><th scope="col">Today</th><th scope="col">With this change</th></tr></thead><tbody>${rows}</tbody></table></section>`;
}

function checksMarkup(checks) {
  const passed = checks.filter(check => check.passed).length;
  return `<section class="practice-card" aria-labelledby="practice-tests"><h3 class="practice-card-title" id="practice-tests">${passed} of ${checks.length} tests pass</h3><ul class="practice-checks">${checks.map(check => `<li data-passed="${check.passed}">${icon(check.passed ? 'check' : 'x')}${escape(check.name)}</li>`).join('')}</ul></section>`;
}

const signs = { same: ' ', in: '+', out: '−' };
const spoken = { same: '', in: '<span class="sr-only">Added: </span>', out: '<span class="sr-only">Removed: </span>' };

function diffMarkup(files) {
  return `<section class="practice-card practice-diff" aria-labelledby="practice-code"><h3 class="practice-card-title" id="practice-code">The change, in ${files.length === 1 ? 'one file' : `${files.length} files`}</h3>${files.map(file => `<figure class="practice-file"><figcaption class="mono">${escape(file.name)}</figcaption><pre tabindex="0" data-private aria-label="${escape(file.name)}">${file.lines.map(line => `<span class="practice-line" data-kind="${line.kind}"><span class="practice-sign" aria-hidden="true">${signs[line.kind]}</span>${spoken[line.kind]}${escape(line.text)}</span>`).join('')}</pre></figure>`).join('')}</section>`;
}

const press = (event, label, options = {}) => button({ label, action: 'practice', data: { event }, id: `practice-${event.replace(':', '-')}`, ...options });

function decideMarkup(round) {
  const change = practiceChange(round.answer, round.repaired);
  const choice = round.sending
    ? `<section class="practice-card practice-send" aria-labelledby="practice-send-title"><h3 class="practice-card-title" id="practice-send-title" tabindex="-1">What should change?</h3>${round.hint ? `<p class="practice-hint" role="status">${escape(round.hint)}</p>` : ''}<div class="practice-actions">${press('change:discount', 'The discount is wrong')}${press('change:shipping', 'Leave free shipping as it was')}${press('keep', 'Nothing, I keep reading', { variant: 'ghost' })}</div></section>`
    : `<div class="practice-actions">${press('merge', 'Merge', { icon: 'pull-request', variant: 'primary' })}${round.repaired ? '' : press('send-back', 'Send back', { icon: 'undo' })}</div>`;
  return `<div class="practice-result"><div class="practice-outcome">${invoiceMarkup(change)}${checksMarkup(change.checks)}</div>${diffMarkup(change.files)}</div>${choice}`;
}

const heads = {
  give: ['Give an agent a task', 'This is a made-up task. No agent runs and nothing costs money.'],
  read: ['The agent is working', ''],
  ask: ['The agent has a question for you', 'The task does not say it, so the agent stopped and asks. It costs nothing while it waits.'],
  build: ['The agent goes on with your answer', ''],
  decide: ['Decide on the result', 'The code and the tests on this page are real and just ran in your browser. Does the change do what you asked, and only that?'],
  repair: ['The agent changes it', ''],
  repaired: ['Is it right now?', 'The agent continued on the same pull request and added a test.'],
};

function doneHead(round) {
  if (round.repaired) return ['You caught it', 'The change also made shipping cost money again for orders between €50 and €500, and every test passed. Tests only check what somebody thought of. You saw what nobody asked for.'];
  return ['Merged, with one surprise', `The change also moved free shipping from €50 to €500, so this customer now pays ${euro(6.95)}. Every test passed, because none of them looks at shipping. That is why you read a change before you merge it.`];
}

function practiceFirstStep(step) {
  if (step.stage !== 'connect') return { text: step.stage === 'task' ? step.text : `Your project ${step.name} has one next step: ${step.title}.`, label: 'Open the project', href: `#projects/${encodeURIComponent(step.id)}` };
  if (step.offered || step.manage) return { text: 'Connect your own code and tasks. Unfold asks for them one at a time.', label: 'Make a project', href: '#projects/new' };
  return { text: 'An administrator connects your code and tasks once. This message tells them where.', label: 'Copy the message', action: 'help-copy-request' };
}

/**
 * What somebody does after the practice round, from what waits for them now: the first real thing, never a list.
 * @param {import('./help.js').HelpFacts} facts
 * @param {import('./core/guides.js').GuideContext} context
 * @returns {{ text: string, label: string, href?: string, action?: string }}
 */
export function practiceFollowUp(facts, context) {
  if (context.acts && facts.questions.length) return { text: `An agent has a question for you about “${facts.questions[0].title}”.`, label: 'Answer it', href: `#work/${encodeURIComponent(facts.questions[0].id)}?answer=open` };
  if (context.acts && facts.reviews.length) return { text: `A result waits for you: “${facts.reviews[0].title}”.`, label: 'Look at it', href: `#work/${encodeURIComponent(facts.reviews[0].id)}` };
  if (context.acts && facts.firstStep) return practiceFirstStep(facts.firstStep);
  const [first] = facts.first?.tasks ?? [];
  if (context.acts && first) return { text: `Your own task “${first.title}” says when it is done, so agents can start on it.`, label: 'Look at this task', href: first.href };
  if (context.acts && context.hasTasks) return { text: 'Your own tasks are ready to give away. Start with a small one that says when it is done.', label: 'Choose a task', href: '#tasks' };
  if (context.admin) return { text: 'Connect your own code and tasks. Unfold asks for them one at a time.', label: 'Make a project', href: '#projects/new' };
  if (context.starts) return { text: 'Say what you want in one sentence, and agents start on it.', label: 'Start work', action: 'start-work' };
  return { text: 'See what the agents of your Teams are doing.', label: 'Open Now', href: '#now' };
}

function doneMarkup(round, next, { messages, demo }) {
  const took = round.seconds && round.seconds < 10 * minute ? ` It took you ${round.seconds < minute ? `${round.seconds} seconds` : `${Math.round(round.seconds / minute)} ${Math.round(round.seconds / minute) === 1 ? 'minute' : 'minutes'}`}.` : '';
  const again = round.repaired ? '' : press('look-again', 'Look at the change again');
  const tell = messages && !messages.on ? `<p class="practice-real">${richText('Unfold can send you a message when it needs you, so you never have to check.')} <a href="#settings/notifications">Choose your messages</a></p>` : '';
  return `<section class="practice-card"><h3 class="practice-card-title">That is all there is to it</h3><p>You gave a task, answered one question and decided on the result.${took} The rest is up to the agents.</p>${tell}</section><section class="practice-card practice-next" aria-labelledby="practice-next-title"><h3 class="practice-card-title" id="practice-next-title">${demo ? 'Look around in this demo' : 'Now with your own work'}</h3><p data-private>${escape(next.text)}</p><div class="practice-actions">${button({ label: next.label, icon: 'arrow', variant: 'primary', href: next.href, action: next.action, id: 'practice-follow' })}${again}${press('again', 'Practice again', { variant: 'ghost' })}</div></section>`;
}

const realPlace = {
  give: context => context.handOver === 'assign' ? `With real work you assign the task in ${context.tracker}.` : 'With real work you do this on **Tasks**, with **Hand to**.',
  ask: () => 'With real work the question is on **Now**, and in the message you get.',
  decide: () => 'With real work you read and merge the pull request where you always do.',
};

/**
 * The practice round on screen: one made-up task, three decisions.
 * @param {PracticeState} round
 * @param {{ context: import('./core/guides.js').GuideContext, facts: import('./help.js').HelpFacts }} person
 */
export function practiceMarkup(round, { context, facts }) {
  const { moment } = round;
  const [title, lead] = moment === 'done' ? doneHead(round) : heads[moment === 'decide' && round.repaired ? 'repaired' : moment];
  const bodies = {
    give: () => `${task}<div class="practice-actions">${press('give', 'Hand to an agent', { icon: 'send', variant: 'primary' })}</div>`,
    ask: () => `<section class="practice-card practice-question"><p class="practice-ask">${escape(practiceQuestion.text)}</p><div class="practice-actions">${Object.entries(practiceQuestion.answers).map(([id, label]) => press(`answer:${id}`, label)).join('')}</div></section>`,
    decide: () => decideMarkup(round),
    done: () => doneMarkup(round, practiceFollowUp(facts, context), { messages: facts.messages, demo: context.demo }),
  };
  const body = agentWorks(round) ? workMarkup(moment) : bodies[moment]();
  const real = realPlace[moment] ? `<p class="practice-real">${richText(realPlace[moment](context))}</p>` : '';
  return `<div class="practice" data-moment="${moment}">${progress(moment)}<header class="practice-head"><h2 class="practice-title" id="practice-title" tabindex="-1">${escape(title)}</h2>${lead ? `<p class="practice-lead">${escape(lead)}</p>` : ''}</header>${body}${real}</div>`;
}
