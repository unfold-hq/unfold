import { escape } from '../../core/dom.js';
import { listed, namedDate, plural } from '../../core/format.js';
import { button, callout, choices, cluster, demoNote, dialogFrame, field, note, row, rows, section, stack, timeAgo, toggle } from '../../components/index.js';

/** How much a person can tell every agent at once. */
export const coordinationWords = 1000;

const link = (id, title) => id ? `<a href="#work/${escape(id)}">${escape(title || `Work Item ${id}`)}</a>` : escape(title);
const answerer = message => ({ coordinator: 'The coordinator', agent: `The agent of ${message.toTitle || 'the other task'}`, person: 'A person' })[message.by] ?? message.by;

const heading = {
  question: message => message.to ? `${link(message.from, message.fromTitle)} asks ${link(message.to, message.toTitle)}` : `${link(message.from, message.fromTitle)} asks`,
  tell: message => `${link(message.from, message.fromTitle)} tells ${link(message.to, message.toTitle)}`,
  said: message => `${link(message.from, message.fromTitle)} tells every agent of ${message.toTitle ? `the Epic ${escape(message.toTitle)}` : 'this project'}`,
  decision: message => message.from ? `Decided for ${link(message.from, message.fromTitle)}, shared with every agent` : `${escape(message.by)} tells every agent`,
  delivered: message => `${link(message.from, message.fromTitle)} is merged, shared with every agent`,
};

/** Where a message is, in words, or '' when its heading says it all. */
export function messageStanding(message) {
  if (message.state === 'missed') return `Not passed on. ${message.reason}`.trim();
  if (message.state === 'person') return `Waits for a person. ${message.reason}`.trim();
  if (message.state === 'asked') return message.reason || 'Waits for the agent of the other task.';
  if (message.state === 'waiting') return message.kind === 'question' ? 'The coordinator looks for an answer.' : 'On its way.';
  if (message.state === 'proposed') return 'The coordinator found an answer. Send it?';
  return message.state === 'answering' ? 'The answer is on its way.' : '';
}

function answerOf(message) {
  if (!message.answer) return '';
  const quotes = message.quotes.map(({ words, source }) => `<li><q data-private>${escape(words)}</q> ${escape(source)}</li>`).join('');
  return [note({ text: `${answerer(message)} ${message.state === 'proposed' ? 'proposes' : 'answered'}:` }), `<p data-private>${escape(message.answer)}</p>`, quotes ? `<ul>${quotes}</ul>` : ''];
}

const decisions = message => stack([
  button({ label: 'Send the answer', size: 'sm', variant: 'primary', action: 'coordination-send', data: { message: message.id } }),
  button({ label: 'Answer it myself', size: 'sm', variant: 'ghost', action: 'coordination-leave', data: { message: message.id, item: message.from } }),
], { gap: 'xs' });

function messageRow(message, mayEdit) {
  const waits = message.state === 'proposed';
  return row({
    titleHtml: heading[message.kind](message), icon: waits ? 'pause-circle' : 'send', tone: waits ? 'attention' : undefined, textHtml: `<span data-private>${escape(message.text)}</span>`, time: timeAgo(message.createdAt),
    extra: stack([...[answerOf(message)].flat(), note({ text: messageStanding(message) })], { gap: 'xs' }), controls: waits && mayEdit ? decisions(message) : '',
  });
}

const whenTheyTalk = live => live === null ? '' : live ? ' They reach each other while they work.' : ' They reach each other when a Run ends: this Ploeg does not let agents talk while they work.';
const standsFor = { answer: 'It sends an answer that is settled already.', propose: 'It shows you an answer before it is sent.' };

function switched({ on, mayEdit, introduced, live = null }) {
  if (!on) return [note({ text: 'Agents on this project do not know about each other. A coordinator tells them who works on what, passes on their messages and shares what is decided.' }), mayEdit ? button({ label: 'Let agents work together', size: 'sm', action: 'coordination-edit' }) : ''];
  const known = introduced ? `${plural(introduced, 'task knows', 'tasks know')} about the others.` : 'No task needed to know about the others yet.';
  return [
    note({ text: `On until ${namedDate(`${on.until}T12:00:00`)}, switched on by ${on.person}. ${standsFor[on.mode]} ${known}${whenTheyTalk(live)}` }),
    mayEdit ? cluster([button({ label: 'Tell every agent', size: 'sm', action: 'coordination-tell' }), button({ label: 'Change', size: 'sm', action: 'coordination-edit' }), button({ label: 'Stop', size: 'sm', variant: 'danger-ghost', action: 'coordination-stop', ariaLabel: 'Stop the coordinator of this project' })]) : '',
  ];
}

const newest = 5;

/** The part of a project's settings on how its agents work together: the switch, what waits for a person and every message. It stands open while an answer waits. Empty until it is read. */
export function togetherSection(coordination, open = false) {
  if (!coordination) return '';
  const { messages, mayEdit, hidden, demo, on } = coordination;
  const asks = messages.filter(message => message.state === 'proposed');
  const rest = messages.filter(message => message.state !== 'proposed');
  const list = (entries, label) => rows(entries.map(message => messageRow(message, mayEdit)), { label, framed: true });
  const older = rest.slice(newest);
  return section({
    id: 'project-together', title: 'Working together', count: asks.length || undefined, fold: true, open: open || asks.length > 0, note: on ? `On until ${escape(namedDate(`${on.until}T12:00:00`))}` : 'Off',
    body: stack([
      demo ? demoNote('No agent runs in this demo, so nothing is passed on') : '', ...switched(coordination),
      list(asks, 'Answers to look at'), list(rest.slice(0, newest), 'Messages between agents'),
      older.length ? section({ id: 'project-together-older', title: plural(older.length, 'older message'), level: 3, fold: true, body: list(older, 'Older messages') }) : '',
      hidden ? note({ text: `${plural(hidden, 'message is', 'messages are')} about work of Teams you are not in.` }) : '',
    ]),
  });
}

const sheet = ({ title, form, body, submit }) => dialogFrame({
  title, titleId: 'confirm-title', form, body: [...body, '<div id="coordination-failure" role="alert"></div>'],
  actions: [button({ label: 'Cancel', variant: 'ghost', action: 'close-dialog' }), button({ label: submit, type: 'submit', variant: 'primary' })],
});

/** The sheet that switches the coordinator on or changes it. */
export function coordinationForm({ on, answers }) {
  return sheet({
    title: 'Let agents work together', form: 'coordination', submit: on ? 'Save' : 'Switch on',
    body: [
      '<p>The coordinator acts for you. It tells each agent who works on what, passes on what they ask and tell each other, and shares every decision and merged task.</p>',
      answers ? '' : callout({ icon: 'info', title: 'Questions to a person stay with you', body: '<p>This Unfold has no model to look for answers. Agents still reach each other and get every decision.</p>' }),
      choices({
        name: 'mode', id: 'coordination-mode', legend: 'When an agent asks something that is settled already', value: on?.mode ?? 'propose',
        options: [{ value: 'propose', label: 'Show me the answer first', hint: 'The task waits until you send it.' }, { value: 'answer', label: 'Send the answer', hint: 'At most twice for one task. The answer always comes with the words it rests on.' }],
      }),
      note({ text: 'It never merges, changes a task or raises a budget. A task that goes on after an answer uses its own budget. It stops by itself after 30 days.' }),
    ],
  });
}

/** The sheet in which a person tells every agent of the project something, and when they say so the agents of the `others`: the projects of the same client. */
export function tellForm(others = []) {
  return sheet({
    title: 'Tell every agent', form: 'coordination-tell', submit: 'Tell them',
    body: [
      field({ id: 'coordination-text', label: 'What did you decide?', name: 'text', type: 'textarea', rows: 5, maxlength: coordinationWords, required: true, hint: 'Agents at work read it within minutes. Tasks that start later get it too.' }),
      others.length ? toggle({ id: 'coordination-client', name: 'client', label: `Also tell the agents of ${listed(others)}`, hint: 'For the same client. Agents never pass anything between projects by themselves.' }) : '',
    ],
  });
}
