import { button, composer, disclosure, message, messageList, note, section, segmented, skeleton, stack } from '../../components/index.js';
import { noteLimit } from '../../core/blackboard.js';
import { escape } from '../../core/dom.js';
import { dateTime, money, namedDate, plural } from '../../core/format.js';
import { costStatusWords, costStatusWord } from '../../core/states.js';

/** The one field on the page where a person says something, whoever reads it. */
export const talkField = 'work-talk-text';
const shownAsks = 3;
const longestSteer = 16_000;
const longestQuestion = 2000;

function costOf({ source, status, costStatus, costUsd }) {
  if (source === 'record' && status === 'answered') return 'Answered from the record, no model call';
  if (costStatus === 'demo') return 'Demo answer, no model call';
  if (costStatus === 'settled' && costUsd === 0 && status !== 'answered') return 'Nothing charged';
  if (typeof costUsd !== 'number' || costStatus === 'unknown' || !Object.hasOwn(costStatusWords, costStatus)) return `Cost ${costStatusWords.unknown}`;
  return `Cost ${money(costUsd)}${costStatus === 'settled' ? '' : `, ${costStatusWord(costStatus)}`}`;
}

function answerExtra(ask, modelOffered) {
  if (!modelOffered) return '';
  const small = options => button({ size: 'sm', variant: 'ghost', data: { id: ask.id }, ...options });
  if (ask.source === 'record' && ask.status === 'answered') return small({ label: 'Ask the model anyway', icon: 'help-circle', action: 'work-ask-model', title: 'One model call, paid from your Team’s Ask Allowance' });
  return ask.status === 'failed' && ask.retryable ? small({ label: 'Ask again', icon: 'refresh', action: 'work-ask-again', title: 'Puts the question in the field so you can send it again' }) : '';
}

function exchange(ask, { viewer, modelOffered }) {
  const own = Boolean(viewer) && ask.askerId === viewer.id;
  const question = message({ own, who: own ? '' : ask.askerName || 'Someone', time: ask.createdAt ? escape(dateTime(ask.createdAt)) : '', text: ask.question });
  if (ask.status === 'answering') return [question, message({ who: 'Unfold', body: '<p aria-busy="true">Answering…</p>' })];
  const cut = ask.status === 'answered' && ask.cutOff ? 'The model stopped at its length limit, so this answer may be cut off. ' : '';
  return [question, message({ who: 'Unfold', text: ask.status === 'answered' ? ask.answer : ask.failure || 'No answer.', extra: [note({ text: `${cut}${costOf(ask)}.` }), answerExtra(ask, modelOffered)] })];
}

function conversation(asks, { id, draft, viewer, modelOffered }) {
  if (!asks) return skeleton({ rows: 2, variant: 'text' });
  if (asks.error) return `<p class="field-error" role="alert">${escape(asks.error)}</p>`;
  const pending = draft ? [{ askerId: viewer?.id, askerName: 'You', question: draft, status: 'answering' }] : [];
  const all = [...asks.items].reverse().concat(pending).map(ask => exchange(ask, { viewer, modelOffered }));
  if (!all.length) return '';
  const earlier = all.slice(0, -shownAsks);
  return stack([
    earlier.length ? disclosure({ summary: plural(earlier.length, 'earlier question'), plain: true, id: `work-asks-earlier-${id}`, body: messageList(earlier.flat(), { label: 'Earlier questions' }) }) : '',
    `<div id="work-ask-list" tabindex="-1">${messageList(all.slice(-shownAsks).flat(), { label: 'Questions about this work' })}</div>`,
  ]);
}

function allowanceOf({ allowance }) {
  if (!allowance) return { note: 'The agents do not see this.' };
  if (!allowance.asksEnabled) return { closed: true, note: 'The agents do not see this. Your Team has no model for questions the record cannot answer.' };
  const left = Math.max(0, allowance.remainingUsd);
  if (allowance.remainingUsd < allowance.askBudgetUsd) return { closed: true, note: `The agents do not see this. Your Team’s Ask Allowance is used up until ${namedDate(allowance.resetAt)}; what the record answers is free.` };
  return { note: `The agents do not see this. What the record cannot answer comes out of the ${money(left)} left of your Team’s ${money(allowance.limitUsd)} this month.` };
}

const send = label => button({ id: 'work-talk-send', label, icon: 'send', variant: 'secondary', type: 'submit' });

function tell(view) {
  if (view.canSteer) return { form: 'work-steer', data: { id: view.id, session: view.session.id }, maxlength: longestSteer, note: 'The agent at work reads this during its task if its harness can, else the next one does.', actions: send('Send') };
  return { form: 'work-note', data: { id: view.id }, maxlength: noteLimit, note: 'The next agent starts with this, and the one at work can read it before it finishes. A note costs nothing by itself.', actions: send('Leave note') };
}

const ask = (view, words) => ({ form: 'work-ask', data: { id: view.id }, name: 'question', maxlength: longestQuestion, note: words, actions: send('Ask') });

/**
 * The one place to talk about a Work Item: the questions people asked with their answers, and a field that either tells
 * the agents something or asks what the record knows. It says before sending who reads the words and what they cost.
 * @param {object} view A `workView` result.
 * @param {object} options
 * @param {{ items: object[], allowance?: object|null, demo?: boolean, error?: string }|null} options.asks Null while loading.
 * @param {boolean} [options.asksEnabled]
 * @param {'tell'|'ask'} [options.mode] What the person chose; without it, telling the agents when that is possible.
 * @param {string} [options.draft] The question that is being answered.
 * @param {{ id?: string }|null} [options.viewer]
 * @param {boolean} [options.addingFile]
 * @returns {string}
 */
export function talkPart(view, { asks, asksEnabled = true, mode, draft = '', viewer = null, addingFile = false }) {
  const canTell = view.canSteer || view.canNote;
  const allowance = allowanceOf(asks ?? {});
  const chosen = canTell && (mode !== 'ask' || !asksEnabled) ? 'tell' : 'ask';
  const said = chosen === 'tell' ? tell(view) : ask(view, asks?.demo ? 'The agents do not see this. In the demo the answers come from fixed rules.' : allowance.note);
  const file = view.canAddContext ? button({ label: 'Add a file', icon: 'plus', size: 'sm', variant: 'ghost', action: 'work-context-add', busy: addingFile }) : '';
  const words = chosen === 'tell' ? 'Tell the agents what to change' : 'Why did it stop? What has it cost?';
  const field = canTell || asksEnabled ? composer({ ...said, id: talkField, label: words, placeholder: words, lead: file }) : file;
  return section({
    id: 'work-talk', title: 'Tell or ask',
    actions: canTell && asksEnabled ? segmented({ label: 'Who reads your words', action: 'work-talk-mode', items: [{ id: 'tell', label: 'Tell the agents', selected: chosen === 'tell' }, { id: 'ask', label: 'Ask about it', selected: chosen === 'ask' }] }) : '',
    body: stack([
      asksEnabled ? conversation(asks, { id: view.id, draft, viewer, modelOffered: Boolean(asks) && !asks.demo && !allowance.closed && !draft }) : '',
      field, canTell || !view.steerReason ? '' : note({ text: view.steerReason }),
    ]),
  });
}
