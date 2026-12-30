import { escape } from '../../core/dom.js';
import { dictationMarkup } from '../../core/dictation.js';
import { markdown } from '../../core/markdown.js';
import { waitsHere } from '../../core/project-waits.js';
import { workItemState } from '../../core/states.js';
import { button, callout, composer, iconButton, message, messageList, note, row, rows, segmented, stack, standing, stateBadge, statusLine, withBeside } from '../../components/index.js';
import { isOpen, offerRow } from './offers.js';
import { talkKnows, talkWork } from './beside.js';

/** The longest message the conversation takes. */
export const longestMessage = 4000;

const openOffers = turn => turn.parts.filter(isOpen);
const startable = turn => openOffers(turn).filter(({ title }) => title);

/** Whether the conversation waits for an answer of the person, so that the answer is the button of the page. */
const waitsForAnswer = conversation => Boolean(conversation?.turns.some(turn => openOffers(turn).length));

const newsRow = ({ workItemId, title, state, waitsFor }) => row({ title, href: `#work/${workItemId}`, badge: stateBadge(workItemState(state)), textHtml: waitsFor ? `<span data-private>${escape(waitsFor)}</span>` : '' });

const problem = (text, turn) => callout({
  tone: 'attention', body: `<p>${escape(text)}</p>`,
  actions: turn.text && !turn.parts.some(part => part.kind === 'offer') ? button({ label: 'Fill it in yourself', size: 'sm', action: 'talk-form', data: { turn: turn.id } }) : '',
});

/** The parts of an answer in the order they came, with rows that follow each other in one list. */
function answerParts(turn, first) {
  const drawn = [];
  let list = null;
  for (const part of turn.parts) {
    if (part.kind === 'offer' || part.kind === 'news') {
      if (!list) drawn.push(list = []);
      list.push(part.kind === 'news' ? newsRow(part) : offerRow(part, { asked: turn.text, leads: part.id === first }));
      continue;
    }
    list = null;
    drawn.push(part.kind === 'said' ? `<div class="message-body prose" data-private>${markdown(part.text)}</div>` : problem(part.text, turn));
  }
  return drawn.map(part => Array.isArray(part) ? rows(part, { label: 'What Unfold put ready', framed: true }) : part);
}

function doingNow(turn) {
  if (turn.state === 'active') return `<div role="status">${statusLine({ text: `${turn.doing || 'Thinking'}…`, live: true })}</div>`;
  return turn.state === 'cancelled' ? note({ text: 'You stopped this answer.' }) : '';
}

function turnMessages(turn, leading) {
  const all = startable(turn);
  const together = all.length > 1 ? button({ label: `Start all ${all.length}`, size: 'sm', variant: leading === turn.id ? 'primary' : 'secondary', action: 'offer-all', data: { turn: turn.id } }) : '';
  const first = leading === turn.id && !together ? openOffers(turn)[0]?.id : '';
  const answer = [...answerParts(turn, first), together, doingNow(turn)].filter(Boolean);
  return [
    turn.text ? message({ id: `turn-${turn.id}`, own: true, text: turn.text }) : '',
    answer.length ? message({ id: `${turn.text ? 'answer' : 'turn'}-${turn.id}`, extra: answer }) : '',
  ];
}

const beginning = mayTalk => standing({ id: 'talk-start', head: 'What should change?', sub: mayTalk ? 'Say it in your own words. Unfold turns it into pieces of work, and each one becomes a pull request. You hear it here when one needs you.' : 'Operators start work here. You see how it stands beside this.' });

/** Everything said in the conversation, oldest first. The newest answer that waits for the person has the button of the page. */
export function talkTurns({ conversation }) {
  if (!conversation) return '';
  if (!conversation.turns.length) return beginning(conversation.mayTalk);
  const leading = conversation.turns.findLast(turn => openOffers(turn).length)?.id;
  return stack([conversation.older ? note({ text: 'Older messages are left out.' }) : '', messageList(conversation.turns.flatMap(turn => turnMessages(turn, leading)), { label: 'Conversation' })], { gap: 'lg' });
}

/** The buttons of the message field: a form instead, and send, or stop while an answer is on its way. */
export function talkButtons({ conversation }) {
  return [
    iconButton({ icon: 'plus', label: 'Start with a form: files, another agent', action: 'talk-form' }),
    conversation?.answering ? button({ label: 'Stop', size: 'sm', action: 'talk-stop' }) : button({ label: 'Send', size: 'sm', variant: waitsForAnswer(conversation) ? 'secondary' : 'primary', type: 'submit', id: 'talk-send' }),
  ].join('');
}

const messageField = model => composer({
  form: 'talk', id: 'talk-text', label: 'Your message', value: model.draft ?? '', maxlength: longestMessage, placeholder: 'What should change, or what do you want to know?', sticky: true,
  lead: dictationMarkup('talk-text', model.dictation), actions: `<span class="cluster" id="talk-buttons">${talkButtons(model)}</span>`,
});

/** What a narrow screen shows: the conversation, or the work with how much of it waits for a person. */
export const talkTabs = ({ detail, coordination, tab = 'talk' }) => segmented({
  label: 'Show', action: 'talk-tab',
  items: [{ id: 'talk', label: 'Conversation', selected: tab === 'talk' }, { id: 'work', label: 'Work', count: waitsHere(detail.work, coordination) || undefined, selected: tab === 'work' }],
});

/**
 * A project as people work in it: the conversation, beside it all work by what it needs and what every agent knows.
 * On a narrow screen `tab` says which of the two shows. `next` is the one setup step that is left.
 */
export function projectTalk(model) {
  const { tab = 'talk', next = '' } = model;
  return withBeside({
    id: 'project-talk', shown: tab === 'work' ? 'beside' : 'main', chooser: `<div id="talk-tabs">${talkTabs(model)}</div>`, mainLabel: 'Conversation', besideLabel: 'Work and what agents know',
    main: [`<div id="talk-next">${next}</div>`, `<div id="talk-turns" role="log" aria-live="polite">${talkTurns(model)}</div>`, model.conversation?.mayTalk ? messageField(model) : ''],
    beside: [`<div id="talk-work">${talkWork(model)}</div>`, `<div id="talk-knows">${talkKnows(model)}</div>`],
  });
}
