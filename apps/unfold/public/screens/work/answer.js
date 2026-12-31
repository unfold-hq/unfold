import { button, disclosure, note, section, stack } from '../../components/index.js';
import { markdown } from '../../core/markdown.js';
import { heldByTracker } from '../../core/terms.js';
import { trackerOr } from '../../core/trackers.js';
import { accountParts, writerAccount } from '../../core/writer-account.js';
import { latestShift } from './records.js';

const readAtOnce = 1200;
const prose = text => `<div class="prose" data-private>${markdown(text, { baseLevel: 4 })}</div>`;

/** Whether the agent changed nothing and answered the task instead, so its words are what a person has to judge. */
export function answersTask(detail) {
  const account = writerAccount(detail);
  return Boolean(account?.solution) && !account.earlierShift && latestShift(detail)?.closeReason === 'nothing_changed';
}

/**
 * An answer in two parts, at a blank line outside a code block: what a person reads at once, and the rest. The rest is
 * '' when the whole answer is short enough, or when cutting it would leave only a few lines.
 */
export function answerInParts(text, limit = readAtOnce) {
  if (text.length <= limit * 1.3) return [text, ''];
  const blocks = text.split(/\n{2,}/);
  const first = [];
  let length = 0;
  let inCode = false;
  while (blocks.length && (inCode || !first.length || length + blocks[0].length <= limit)) {
    const block = blocks.shift();
    if ((block.match(/^ {0,3}(?:```|~~~)/gm) ?? []).length % 2) inCode = !inCode;
    first.push(block);
    length += block.length;
  }
  return [first.join('\n\n'), blocks.join('\n\n')];
}

/**
 * The answer an agent gave in place of a change, for the top of the page: the words themselves, with the rest of a long
 * one and the part for developers folded, and whose words they are. '' for work that ended in a change.
 */
export function answerPart(detail) {
  if (!answersTask(detail)) return '';
  const { id } = detail.item;
  const { plain, developers } = accountParts(writerAccount(detail).solution);
  const [first, rest] = answerInParts(plain);
  return section({ id: 'work-answer', title: 'The answer', level: 3, body: stack([
    first ? prose(first) : '',
    rest ? disclosure({ summary: 'Read the rest of the answer', plain: true, id: `work-answer-rest-${id}`, body: prose(rest) }) : '',
    developers ? disclosure({ summary: 'For developers', plain: true, id: `work-developers-${id}`, body: prose(developers) }) : '',
    note({ text: 'The agent’s own words. Nobody checked them.' }),
  ]) });
}

/** The button that finishes a Work Item an agent changed nothing for, on its answer or on what it reported. */
export const takeAnswerButton = (detail, { busy = false } = {}) => button({ label: answersTask(detail) ? 'This answers it' : 'This settles it', icon: 'check', variant: 'primary', action: 'work-take-answer', data: { id: detail.item.id }, busy });

/** What a person reads once Ploeg finished the work on their word: whether the task in its tracker is finished too. */
export function answerTakenNotice(item, { taskDone, replayed }) {
  if (taskDone) return `Finished, and so is the task in ${trackerOr(item.provider)}.`;
  return heldByTracker(item) && !replayed ? `Finished. Ploeg left the task in ${trackerOr(item.provider)} open, so finish it there.` : 'Finished.';
}

/** The button that sends the agents back with what the answer misses. */
export const askOnButton = (item, { variant = 'secondary' } = {}) => button({ label: 'Say what is missing', icon: 'send', variant, action: 'work-retry', data: { id: item.id } });
