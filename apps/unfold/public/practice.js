import { escape } from './core/dom.js';
import { actionList, button, callout, card, cluster, codeChange, columns, page, progressSteps, row, rows, stack, table } from './components/index.js';
import { formatLocale } from './core/format.js';
import { richText } from './core/guides.js';
import { firstStepOffer } from './core/first-steps.js';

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
    if (i < before.length && j < after.length && before[i] === after[j]) { lines.push({ kind: 'context', text: before[i] }); i += 1; j += 1; }
    else if (i < before.length && (j === after.length || longest[i + 1][j] >= longest[i][j + 1])) { lines.push({ kind: 'del', text: before[i] }); i += 1; }
    else { lines.push({ kind: 'add', text: after[j] }); j += 1; }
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
    .filter(file => file.lines.some(line => line.kind !== 'context'));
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
  const at = moment === 'done' ? 4 : decisions[moment];
  const state = index => index + 1 < at ? 'done' : index + 1 === at ? 'now' : 'todo';
  return progressSteps({ label: 'Three decisions', items: ['Give a task', 'Answer a question', 'Decide on the result'].map((title, index) => ({ title, state: state(index) })) });
}

const quiet = markup => `<p class="muted">${markup}</p>`;

const countKind = (file, kind) => file.lines.filter(line => line.kind === kind).length;
const act = (did, what, extra = {}) => ({ type: 'call', key: what, words: { did, doing: did, what, mono: false, more: 0 }, paths: [], ...extra });
const testing = act('Running', 'the tests', { running: true });

function editOf(change, name) {
  const file = change.files.find(each => each.name === name);
  return act('Edited', name, { change: true, lines: file && { added: countKind(file, 'add'), removed: countKind(file, 'del') } });
}

const works = {
  read: () => [act('Read', 'invoice.js'), act('Read', 'shipping.js'), act('Comparing', 'the task with the code', { running: true })],
  build: ({ answer }) => [act('Read', 'your answer'), editOf(practiceChange(answer, false), 'invoice.js'), testing],
  repair: () => [act('Read', 'what you said'), act('Put back', 'free shipping from €50', { change: true }), act('Added', 'a test for free shipping', { change: true }), testing],
};

function workMarkup(round) {
  return card({ body: `<div aria-busy="true">${actionList(works[round.moment](round), { id: 'practice-work', label: 'What the agent does' })}</div>` });
}

const amounts = [['products', 'Products'], ['discount', 'Discount'], ['shipping', 'Shipping'], ['total', 'Total']];

function invoiceMarkup({ before, after }) {
  const amount = (invoice, key) => invoice[key] === undefined ? '' : key === 'discount' && invoice[key] ? `−${euro(invoice[key])}` : key === 'shipping' && !invoice[key] ? 'Free' : euro(invoice[key]);
  const strong = (key, text) => key === 'total' ? `<strong>${text}</strong>` : text;
  return card({
    id: 'practice-invoice', title: 'The invoice of a returning customer', subtitle: exampleOrder.lines.map(line => `${line.name} ${euro(line.price)}`).join(' · '), flush: true,
    body: table({
      caption: 'The invoice today and with this change', rowHeader: true, region: false,
      columns: [{ key: 'line', label: 'Line' }, { key: 'before', label: 'Today', numeric: true }, { key: 'after', label: 'With this change', numeric: true }],
      rows: amounts.map(([key, label]) => ({ line: strong(key, label), before: strong(key, amount(before, key) || '—'), after: strong(key, amount(after, key)) })),
    }),
  });
}

function checksMarkup(checks) {
  const passed = checks.filter(check => check.passed).length;
  return card({
    id: 'practice-tests', title: `${passed} of ${checks.length} tests pass`, flush: true,
    body: rows(checks.map(check => row({ icon: check.passed ? 'check' : 'x', tone: check.passed ? 'success' : 'danger', title: check.name, meta: [check.passed ? 'Passed' : 'Failed'] }))),
  });
}

function diffMarkup(files) {
  return card({ id: 'practice-code', title: `The change, in ${files.length === 1 ? 'one file' : `${files.length} files`}`, body: stack(files.map(file => codeChange(file)), { gap: 'sm' }) });
}

const press = (event, label, options = {}) => button({ label, action: 'practice', data: { event }, id: `practice-${event.replace(':', '-')}`, ...options });

const sendBack = round => card({
  id: 'practice-send', title: 'What should change?',
  body: stack([
    round.hint && `<div role="status">${callout({ tone: 'attention', body: `<p>${escape(round.hint)}</p>` })}</div>`,
    cluster([press('change:discount', 'The discount is wrong'), press('change:shipping', 'Leave free shipping as it was'), press('keep', 'Nothing, I keep reading', { variant: 'ghost' })]),
  ], { gap: 'sm' }),
});

function decideMarkup(round) {
  const change = practiceChange(round.answer, round.repaired);
  return stack([
    columns([stack([invoiceMarkup(change), checksMarkup(change.checks)], { gap: 'md' }), diffMarkup(change.files)], { min: 'md' }),
    round.sending ? sendBack(round) : cluster([press('merge', 'Merge', { icon: 'pull-request', variant: 'primary' }), !round.repaired && press('send-back', 'Send back', { icon: 'undo' })]),
  ], { gap: 'md' });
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
  const offer = firstStepOffer(step);
  return step.stage === 'project' ? { ...offer, text: `Your project ${step.name} has one next step: ${step.title}.` } : offer;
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

function timeTaken(seconds) {
  if (!seconds || seconds >= 10 * minute) return '';
  if (seconds < minute) return ` It took you ${seconds} seconds.`;
  const minutes = Math.round(seconds / minute);
  return ` It took you ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`;
}

function doneMarkup(round, next, { messages, demo }) {
  const silent = messages && !messages.on && quiet('Unfold can send you a message when it needs you, so you never have to check. <a href="#settings/notifications">Choose your messages</a>');
  return stack([
    `<p>You gave a task, answered one question and decided on the result.${timeTaken(round.seconds)} The rest is up to the agents.</p>`,
    silent,
    card({
      id: 'practice-next', title: demo ? 'Look around in this demo' : 'Now with your own work',
      body: stack([
        `<p data-private>${escape(next.text)}</p>`,
        cluster([
          button({ label: next.label, icon: 'arrow', variant: 'primary', href: next.href, action: next.action, id: 'practice-follow' }),
          !round.repaired && press('look-again', 'Look at the change again'),
          press('again', 'Practice again', { variant: 'ghost' }),
        ]),
      ], { gap: 'sm' }),
    }),
  ], { gap: 'md' });
}

const realPlace = {
  give: context => context.handOver === 'assign' ? `With real work you assign the task in ${context.tracker}.` : 'With real work you do this on **Tasks**, with **Hand to**.',
  ask: () => 'With real work the question is on **Now**, and in the message you get.',
  decide: () => 'With real work you read and merge the pull request where you always do.',
};

const task = card({
  title: 'Give returning customers 10% off', level: 3,
  body: stack([
    '<p>Somebody who ordered before pays 10% less. Show the discount on its own line of the invoice.</p>',
    cluster([press('give', 'Hand to an agent', { icon: 'send', variant: 'primary' })]),
  ], { gap: 'md' }),
});

const question = card({
  title: practiceQuestion.text, level: 3,
  body: cluster(Object.entries(practiceQuestion.answers).map(([id, label]) => press(`answer:${id}`, label))),
});

const patience = 'With real work this takes longer, and you do something else. Unfold sends you a message when it needs you.';

/**
 * The practice round on screen: one made-up task, three decisions.
 * @param {PracticeState} round
 * @param {{ context: import('./core/guides.js').GuideContext, facts: import('./help.js').HelpFacts }} person
 */
export function practiceMarkup(round, { context, facts }) {
  const { moment } = round;
  const [title, lead] = moment === 'done' ? doneHead(round) : heads[moment === 'decide' && round.repaired ? 'repaired' : moment];
  const bodies = {
    give: () => task,
    ask: () => question,
    decide: () => decideMarkup(round),
    done: () => doneMarkup(round, practiceFollowUp(facts, context), { messages: facts.messages, demo: context.demo }),
  };
  const aside = agentWorks(round) ? patience : realPlace[moment] ? richText(realPlace[moment](context)) : '';
  return page([
    progress(moment),
    stack([`<h2 class="section-title" id="practice-title" tabindex="-1">${escape(title)}</h2>`, lead && quiet(escape(lead))], { gap: 'xs' }),
    agentWorks(round) ? workMarkup(round) : bodies[moment](),
    aside && quiet(aside),
  ], { width: moment === 'decide' ? 'full' : 'reading', id: 'practice' });
}
